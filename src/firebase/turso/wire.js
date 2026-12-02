// 🔁 صيغة تخزين البيانات في Turso (مشتركة بين المتصفح والسيرفر وسكربت النقل).
//
// كل مستند بيتخزن JSON. الأنواع اللي JSON مابيعرفهاش بتتحول كده:
//   Timestamp / Date  → نص '@ts:2026-12-02T11:45:00.123456789Z' (طول ثابت، فالترتيب والمقارنة في SQL صح)
//   نص بيبدأ بـ '@'   → بيتخزن بـ '@' زيادة ('@@...') عشان مايتلخبطش مع التاريخ
//   GeoPoint          → { "__geo": [lat, lng] }
//   DocumentReference → { "__ref": "collection/id" }
//   Bytes             → { "__bytes": "base64" }
//   NaN / Infinity    → { "__num": "NaN" }
//   serverTimestamp() / increment() / arrayUnion() / arrayRemove() / deleteField()
//                     → { "__op": ... } وبتتنفذ على السيرفر وقت الحفظ
// الملف ده مايعتمدش على أي مكتبة، عشان يشتغل في المتصفح وفي Node.

export const TS_PREFIX = '@ts:';
const MARKERS = ['__geo', '__ref', '__bytes', '__num', '__op'];

const pad = (n, w) => String(n).padStart(w, '0');

/** ثواني + نانو ثانية → '@ts:YYYY-MM-DDTHH:mm:ss.nnnnnnnnnZ' */
export function tsFromParts(seconds, nanos = 0) {
  const iso = new Date(seconds * 1000).toISOString(); // ...ss.000Z
  return `${TS_PREFIX}${iso.slice(0, 19)}.${pad(Math.max(0, Math.floor(nanos)), 9)}Z`;
}
export const tsFromMillis = (ms) => {
  const s = Math.floor(ms / 1000);
  return tsFromParts(s, Math.round((ms - s * 1000) * 1e6));
};
/** '@ts:...' → { seconds, nanoseconds } */
export function tsToParts(str) {
  const body = str.slice(TS_PREFIX.length);
  const seconds = Math.floor(Date.parse(`${body.slice(0, 19)}Z`) / 1000);
  const frac = (body.slice(20, -1) || '0').padEnd(9, '0').slice(0, 9);
  return { seconds, nanoseconds: Number(frac) };
}
export const isTs = (v) => typeof v === 'string' && v.startsWith(TS_PREFIX);

const isPlain = (v) => v !== null && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
export const isMarker = (v) => isPlain(v) && Object.keys(v).length === 1 && MARKERS.includes(Object.keys(v)[0]);
export const isOp = (v) => isPlain(v) && Object.keys(v).length === 1 && '__op' in v;

const toB64 = (u8) => {
  if (typeof globalThis.Buffer !== 'undefined') return globalThis.Buffer.from(u8).toString('base64');
  let s = ''; for (let i = 0; i < u8.length; i += 1) s += String.fromCharCode(u8[i]);
  return btoa(s);
};

/**
 * قيمة JavaScript (من التطبيق أو من firebase-admin) → قيمة JSON للتخزين.
 * undefined بترجع undefined (والمفتاح بيتشال)، زي ignoreUndefinedProperties.
 */
export function encodeValue(v) {
  if (v === undefined) return undefined;
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.startsWith('@') ? `@${v}` : v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : { __num: String(v) };
  if (typeof v === 'bigint') return Number(v);
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : tsFromMillis(v.getTime());
  if (typeof v === 'object') {
    if (v.__sentinel) return { __op: v.__sentinel.op === 'serverTimestamp' || v.__sentinel.op === 'delete' ? v.__sentinel.op : encodeOp(v.__sentinel) };
    // Timestamp (بتاعنا أو بتاع firebase-admin أو كائن {seconds, nanoseconds} من نسخة احتياطية)
    if (typeof v.toMillis === 'function' && typeof v.seconds === 'number') return tsFromParts(v.seconds, v.nanoseconds || 0);
    if (typeof v._seconds === 'number' && typeof v._nanoseconds === 'number') return tsFromParts(v._seconds, v._nanoseconds);
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number' && Object.keys(v).length <= 2 && !isPlain(v)) return { __geo: [v.latitude, v.longitude] };
    if (typeof v._latitude === 'number' && typeof v._longitude === 'number') return { __geo: [v._latitude, v._longitude] };
    if ((v.type === 'document' || v.constructor?.name === 'DocumentReference') && typeof v.path === 'string' && !isPlain(v)) return { __ref: v.path };
    if (v instanceof Uint8Array) return { __bytes: toB64(v) };
    if (typeof v.toUint8Array === 'function') return { __bytes: toB64(v.toUint8Array()) };
    if (Array.isArray(v)) return v.map((x) => { const e = encodeValue(x); return e === undefined ? null : e; });
    const out = {};
    for (const k of Object.keys(v)) { const e = encodeValue(v[k]); if (e !== undefined) out[k] = e; }
    return out;
  }
  return null; // دوال أو symbols
}
function encodeOp(s) {
  if (s.op === 'increment') return { kind: 'increment', n: s.n };
  return { kind: s.op, elems: (s.elems || []).map((x) => { const e = encodeValue(x); return e === undefined ? null : e; }) };
}

/** قيمة مخزنة → قيمة للتطبيق. f = { ts(seconds,nanos), geo(lat,lng), ref(path), bytes(b64) } */
export function decodeValue(v, f) {
  if (v === null || typeof v === 'boolean' || typeof v === 'number') return v;
  if (typeof v === 'string') {
    if (v.startsWith(TS_PREFIX)) { const p = tsToParts(v); return f.ts(p.seconds, p.nanoseconds); }
    return v.startsWith('@@') ? v.slice(1) : v;
  }
  if (Array.isArray(v)) return v.map((x) => decodeValue(x, f));
  if (isMarker(v)) {
    if ('__geo' in v) return f.geo(v.__geo[0], v.__geo[1]);
    if ('__ref' in v) return f.ref(v.__ref);
    if ('__bytes' in v) return f.bytes ? f.bytes(v.__bytes) : v.__bytes;
    if ('__num' in v) return Number(v.__num);
  }
  const out = {};
  for (const k of Object.keys(v)) out[k] = decodeValue(v[k], f);
  return out;
}

/** قيمة من مسار نقطي ('a.b.c') جوه كائن متخزن */
export function getPath(obj, field) {
  let cur = obj;
  for (const seg of String(field).split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur) || isMarker(cur)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
};
export const sameValue = (a, b) => canon(a) === canon(b);

/** تنفيذ قيمة {__op} على القيمة الحالية. بيرجع undefined معناها «امسح الحقل» */
export function applyOp(op, current, nowTs) {
  if (op === 'serverTimestamp') return nowTs;
  if (op === 'delete') return undefined;
  if (op.kind === 'increment') return (typeof current === 'number' ? current : 0) + op.n;
  if (op.kind === 'arrayUnion') {
    const arr = Array.isArray(current) ? [...current] : [];
    for (const e of op.elems) if (!arr.some((x) => sameValue(x, e))) arr.push(e);
    return arr;
  }
  if (op.kind === 'arrayRemove') {
    const arr = Array.isArray(current) ? current : [];
    return arr.filter((x) => !op.elems.some((e) => sameValue(x, e)));
  }
  return undefined;
}

/** حل أي {__op} متداخل في قيمة جديدة (مع القيمة القديمة في نفس المكان لو موجودة) */
export function resolveOps(value, current, nowTs) {
  if (isOp(value)) return applyOp(value.__op, current, nowTs);
  if (Array.isArray(value)) return value.map((x) => { const r = resolveOps(x, undefined, nowTs); return r === undefined ? null : r; });
  if (isPlain(value) && !isMarker(value)) {
    const out = {};
    for (const k of Object.keys(value)) {
      const r = resolveOps(value[k], isPlain(current) ? current[k] : undefined, nowTs);
      if (r !== undefined) out[k] = r;
    }
    return out;
  }
  return value;
}

/** set(..., {merge:true}): دمج عميق للخرائط */
export function mergeDeep(current, patch, nowTs) {
  const out = isPlain(current) && !isMarker(current) ? { ...current } : {};
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (isPlain(v) && !isMarker(v)) out[k] = mergeDeep(out[k], v, nowTs);
    else {
      const r = resolveOps(v, out[k], nowTs);
      if (r === undefined) delete out[k]; else out[k] = r;
    }
  }
  return out;
}

/** updateDoc: المفاتيح مسارات نقطية، والخريطة بتستبدل اللي مكانها */
export function applyUpdate(current, patch, nowTs) {
  const out = structuredCloneSafe(current);
  for (const key of Object.keys(patch)) {
    const segs = key.split('.');
    let node = out;
    for (let i = 0; i < segs.length - 1; i += 1) {
      if (!isPlain(node[segs[i]]) || isMarker(node[segs[i]])) node[segs[i]] = {};
      node = node[segs[i]];
    }
    const last = segs[segs.length - 1];
    const r = resolveOps(patch[key], node[last], nowTs);
    if (r === undefined) delete node[last]; else node[last] = r;
  }
  return out;
}
const structuredCloneSafe = (v) => JSON.parse(JSON.stringify(v || {}));

/** الترتيب الفعلي زي Firestore: orderBy الصريح، أو حقل المقارنة، وفي الآخر رقم المستند */
export function effectiveOrders(filters = [], orders = []) {
  const out = orders.map((o) => ({ f: o.f, dir: o.dir === 'desc' ? 'desc' : 'asc' }));
  if (!out.length) {
    const ineq = filters.find((w) => ['<', '<=', '>', '>=', '!=', 'not-in'].includes(w.op));
    if (ineq) out.push({ f: ineq.f, dir: 'asc' });
  }
  if (!out.some((o) => o.f === '__name__')) out.push({ f: '__name__', dir: out.length ? out[out.length - 1].dir : 'asc' });
  return out;
}
