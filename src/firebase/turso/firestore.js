// 🗄️ بديل لـ 'firebase/firestore' شغال على Turso (عن طريق /api/db على Vercel).
//
// كل كود السيستم بيستورد من 'firebase/firestore' زي ما هو. لما VITE_DB_BACKEND=turso،
// vite.config.js بيوجّه '@firebase/firestore' للملف ده، فكل الشاشات بتشتغل على Turso
// من غير ما نعدّل ولا شاشة. الواجهة هنا نفس واجهة Firestore (اللي السيستم بيستخدمه منها).
//
//  - القراءة: getDoc / getDocs / getCountFromServer / getAggregateFromServer
//  - الكتابة: setDoc / addDoc / updateDoc / deleteDoc / writeBatch / runTransaction
//    (serverTimestamp / increment / arrayUnion / arrayRemove / deleteField بتتنفذ على السيرفر)
//  - التحديث اللحظي (onSnapshot): السيرفر بيتسأل كل شوية «إيه اللي اتغير؟» (طلب صغير جداً)،
//    والاستعلام بيتعاد بس لو الـ collection بتاعته اتغيرت. وتعديلاتك بتظهر فوراً.
//  - النت يقطع: آخر بيانات اتقرت بتتعرض من الجهاز، والتعديلات بتتحفظ وتتبعت لوحدها لما النت يرجع.
import { decodeValue, effectiveOrders, encodeValue, getPath, sameValue } from './wire.js';
import { getSession, sessionExpired } from '../../utils/serverSession.js';

/** @type {Record<string, string | undefined>} */
const ENV = (typeof import.meta !== 'undefined' && import.meta.env) || {};
const POLL_MS = Math.max(3000, Number(ENV.VITE_TURSO_POLL_MS) || 15000);

// ============================================================ أخطاء
export class FirestoreError extends Error {
  constructor(code, message) { super(message); this.code = code; this.name = 'FirebaseError'; }
}

// ============================================================ الاتصال بالسيرفر
/** @type {any} */
const transport = {
  apiUrl: ENV.VITE_TURSO_API_URL || '/api/db',
  fetch: (/** @type {[any, any?]} */ ...a) => globalThis.fetch(...a),
  // 🔐 تذكرة الدخول من السيرفر (src/utils/serverSession.js)
  async token() { return getSession(); },
  onUnauthenticated() { sessionExpired(); },
};
/** للتجارب: تبديل fetch/التوكن/الرابط */
export function __setTransport(t) { Object.assign(transport, t); }

async function call(body, retried = false) {
  let token = null;
  try { token = await transport.token(retried); } catch { /* هيرجع unauthenticated */ }
  let res;
  try {
    res = await transport.fetch(transport.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new FirestoreError('unavailable', `مفيش اتصال بالسيرفر: ${e?.message || e}`);
  }
  const text = await res.text();
  let out;
  try { out = JSON.parse(text); } catch { throw new FirestoreError(res.status >= 500 ? 'unavailable' : 'internal', `رد غير مفهوم من السيرفر (${res.status})`); }
  if (!res.ok || out.error) {
    const code = out.error?.code || 'internal';
    if (code === 'unauthenticated' && token) transport.onUnauthenticated?.();
    throw new FirestoreError(code === 'unauthenticated' ? 'permission-denied' : code, out.error?.message || `HTTP ${res.status}`);
  }
  return out;
}

// ============================================================ كاش القراءة (لو النت قطع)
const memCache = new Map();
const MEM_MAX = 300;
let idbP = null;
const idb = () => {
  if (idbP) return idbP;
  idbP = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open('erp-turso-cache', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return idbP;
};
const idbGet = async (k) => { const d = await idb(); if (!d) return undefined; return new Promise((res) => { try { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch { res(undefined); } }); };
const idbPut = async (k, v) => { const d = await idb(); if (!d) return; try { d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch { /* */ } };
const lastPersist = new Map();
function cachePut(key, docs) {
  memCache.delete(key); memCache.set(key, docs);
  if (memCache.size > MEM_MAX) memCache.delete(memCache.keys().next().value);
  const now = Date.now();
  if (now - (lastPersist.get(key) || 0) > 30000 && docs.length <= 5000) { lastPersist.set(key, now); idbPut(key, docs); }
}
async function cacheGet(key) { if (memCache.has(key)) return memCache.get(key); return idbGet(key); }

// ============================================================ أنواع البيانات
export class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = Math.floor(seconds); this.nanoseconds = Math.floor(nanoseconds); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
  static fromMillis(ms) { const s = Math.floor(ms / 1000); return new Timestamp(s, Math.round((ms - s * 1000) * 1e6)); }
  toDate() { return new Date(this.toMillis()); }
  toMillis() { return this.seconds * 1000 + this.nanoseconds / 1e6; }
  isEqual(o) { return o instanceof Timestamp && o.seconds === this.seconds && o.nanoseconds === this.nanoseconds; }
  valueOf() { return `${String(this.seconds - -62135596800).padStart(12, '0')}.${String(this.nanoseconds).padStart(9, '0')}`; }
  toString() { return `Timestamp(seconds=${this.seconds}, nanoseconds=${this.nanoseconds})`; }
  toJSON() { return { seconds: this.seconds, nanoseconds: this.nanoseconds, type: 'firestore/timestamp/1.0' }; }
}
export class GeoPoint {
  constructor(latitude, longitude) { this.latitude = latitude; this.longitude = longitude; }
  isEqual(o) { return o instanceof GeoPoint && o.latitude === this.latitude && o.longitude === this.longitude; }
  toJSON() { return { latitude: this.latitude, longitude: this.longitude }; }
}
export class Bytes {
  constructor(u8) { this._u8 = u8; }
  static fromBase64String(s) { return new Bytes(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))); }
  static fromUint8Array(u8) { return new Bytes(u8); }
  toUint8Array() { return this._u8; }
  toBase64() { let s = ''; this._u8.forEach((c) => { s += String.fromCharCode(c); }); return btoa(s); }
}
export class FieldPath { constructor(...segs) { this._f = segs.join('.'); } }
const NAME = new FieldPath('__name__');
export const documentId = () => NAME;
const fieldOf = (f) => (f instanceof FieldPath ? f._f : String(f));

const sentinel = (s) => ({ __sentinel: s, isEqual(o) { return sameValue(this.__sentinel, o?.__sentinel); } });
export const serverTimestamp = () => sentinel({ op: 'serverTimestamp' });
export const deleteField = () => sentinel({ op: 'delete' });
export const increment = (n) => sentinel({ op: 'increment', n: Number(n) || 0 });
export const arrayUnion = (...elems) => sentinel({ op: 'arrayUnion', elems });
export const arrayRemove = (...elems) => sentinel({ op: 'arrayRemove', elems });

const DECODERS = {
  ts: (s, n) => new Timestamp(s, n),
  geo: (a, b) => new GeoPoint(a, b),
  ref: (p) => docFromPath(p),
  bytes: (b) => Bytes.fromBase64String(b),
};
const decode = (raw) => decodeValue(raw, DECODERS);

// ============================================================ المراجع
const DB = { type: 'firestore', app: null, toJSON: () => ({ type: 'firestore' }) };
export const getFirestore = (app) => { if (app) DB.app = app; return DB; };
export const initializeFirestore = (app) => getFirestore(app);
const noop = () => ({});
export const persistentLocalCache = noop;
export const persistentMultipleTabManager = noop;
export const persistentSingleTabManager = noop;
export const memoryLocalCache = noop;
export const getPersistentCacheIndexManager = () => null;
export const enablePersistentCacheIndexAutoCreation = () => {};
export const enableIndexedDbPersistence = async () => {};
export const enableMultiTabIndexedDbPersistence = async () => {};
export const clearIndexedDbPersistence = async () => {};
export const enableNetwork = async () => {};
export const disableNetwork = async () => {};
export const waitForPendingWrites = async () => { await flushOutbox(); };
export const terminate = async () => {};
export const connectFirestoreEmulator = () => {};
export const setLogLevel = () => {};

const AUTO_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const autoId = () => {
  const b = new Uint8Array(20); globalThis.crypto.getRandomValues(b);
  let s = ''; for (const x of b) s += AUTO_ID_CHARS[x % 62]; return s;
};
const cleanSegs = (parts) => parts.flatMap((p) => String(p).split('/')).filter(Boolean);

export class Query {
  constructor(parentPath, constraints = [], group = null) { this.type = 'query'; this._parent = parentPath; this._c = constraints; this._group = group; this.firestore = DB; }
  get _query() { return { path: { segments: (this._group || this._parent).split('/') } }; }
  withConverter() { return this; }
}
export class CollectionReference extends Query {
  constructor(path) { super(path); this.type = 'collection'; this.path = path; this.id = path.split('/').pop(); }
  get parent() { const s = this.path.split('/'); return s.length > 1 ? docFromPath(s.slice(0, -1).join('/')) : null; }
}
export class DocumentReference {
  constructor(path) { this.type = 'document'; this.path = path; this.id = path.split('/').pop(); this.firestore = DB; }
  get parent() { return new CollectionReference(this.path.split('/').slice(0, -1).join('/')); }
  withConverter() { return this; }
  toJSON() { return { path: this.path }; }
}
const docFromPath = (p) => new DocumentReference(cleanSegs([p]).join('/'));

export function collection(base, ...rest) {
  const segs = base?.type === 'document' ? [base.path, ...rest] : base?.type === 'collection' ? [base.path, ...rest] : rest;
  const path = cleanSegs(segs).join('/');
  if (path.split('/').length % 2 !== 1) throw new FirestoreError('invalid-argument', `مسار collection غير صحيح: ${path}`);
  return new CollectionReference(path);
}
export function doc(base, ...rest) {
  let segs;
  if (base?.type === 'collection') segs = [base.path, ...(rest.length ? rest : [autoId()])];
  else if (base?.type === 'document') segs = [base.path, ...rest];
  else segs = rest;
  const path = cleanSegs(segs).join('/');
  if (!path || path.split('/').length % 2 !== 0) throw new FirestoreError('invalid-argument', `مسار مستند غير صحيح: ${path}`);
  return new DocumentReference(path);
}
export const collectionGroup = (_db, id) => new Query(null, [], String(id));
export const refEqual = (a, b) => a?.path === b?.path && a?.type === b?.type;
export const queryEqual = (a, b) => JSON.stringify(serializeQuery(a)) === JSON.stringify(serializeQuery(b));

// ============================================================ شروط الاستعلام
export const where = (f, op, v) => ({ kind: 'where', f: fieldOf(f), op, v });
export const orderBy = (f, dir = 'asc') => ({ kind: 'orderBy', f: fieldOf(f), dir });
export const limit = (n) => ({ kind: 'limit', n });
export const limitToLast = (n) => ({ kind: 'limitToLast', n });
const cursor = (kind, start, inclusive) => (...a) => ({ kind, start, inclusive, args: a });
export const startAt = cursor('cursor', true, true);
export const startAfter = cursor('cursor', true, false);
export const endAt = cursor('cursor', false, true);
export const endBefore = cursor('cursor', false, false);
export const and = () => { throw new FirestoreError('unimplemented', 'and() مش مدعوم'); };
export const or = () => { throw new FirestoreError('unimplemented', 'or() مش مدعوم'); };

export function query(base, ...constraints) {
  return new Query(base._parent ?? base.path ?? null, [...(base._c || []), ...constraints.filter(Boolean)], base._group || null);
}

const encFilterVal = (f, v) => {
  if (f !== '__name__') return encodeValue(v);
  const one = (x) => (x?.type === 'document' ? { __ref: x.path } : String(x));
  return Array.isArray(v) ? v.map(one) : one(v);
};
function serializeQuery(q) {
  const out = { filters: [], orders: [] };
  if (q._group) out.group = q._group; else out.parent = q._parent ?? q.path;
  const cursors = [];
  for (const c of q._c || []) {
    if (c.kind === 'where') out.filters.push({ f: c.f, op: c.op, v: encFilterVal(c.f, c.v) });
    else if (c.kind === 'orderBy') out.orders.push({ f: c.f, dir: c.dir });
    else if (c.kind === 'limit') { out.limit = c.n; delete out.limitToLast; }
    else if (c.kind === 'limitToLast') { out.limit = c.n; out.limitToLast = true; }
    else if (c.kind === 'cursor') cursors.push(c);
  }
  const eff = effectiveOrders(out.filters, out.orders);
  for (const c of cursors) {
    const a = c.args[0];
    let values;
    if (a instanceof DocumentSnapshot) {
      if (!a.exists()) throw new FirestoreError('invalid-argument', 'المؤشر لمستند مش موجود');
      values = eff.map((o) => (o.f === '__name__' ? a.id : getPath(a._raw, o.f) ?? null));
    } else values = c.args.map((v, i) => (eff[i]?.f === '__name__' ? (v?.type === 'document' ? v.id : String(v)) : encodeValue(v)));
    out[c.start ? 'start' : 'end'] = { values, inclusive: c.inclusive };
  }
  return out;
}

// ============================================================ اللقطات (snapshots)
export class SnapshotMetadata {
  constructor(fromCache = false) { this.fromCache = fromCache; this.hasPendingWrites = false; }
  isEqual(o) { return o?.fromCache === this.fromCache; }
}
export class DocumentSnapshot {
  constructor(ref, raw, ver, fromCache = false) { this.ref = ref; this.id = ref.id; this._raw = raw; this._ver = ver; this.metadata = new SnapshotMetadata(fromCache); }
  exists() { return this._raw !== null && this._raw !== undefined; }
  data() { return this.exists() ? decode(this._raw) : undefined; }
  get(field) { const f = fieldOf(field); if (f === '__name__') return this.id; const v = this.exists() ? getPath(this._raw, f) : undefined; return v === undefined ? undefined : decode(v); }
}
export class QueryDocumentSnapshot extends DocumentSnapshot {}
export class QuerySnapshot {
  constructor(q, docs, changes, fromCache = false) { this.query = q; this.docs = docs; this._changes = changes; this.metadata = new SnapshotMetadata(fromCache); }
  get size() { return this.docs.length; }
  get empty() { return this.docs.length === 0; }
  forEach(fn, thisArg) { this.docs.forEach(fn, thisArg); }
  docChanges() { return this._changes; }
}
const toDocSnap = (d, fromCache) => new QueryDocumentSnapshot(docFromPath(d.p), d.d, d.v, fromCache);
const firstChanges = (docs) => docs.map((doc, i) => ({ type: 'added', doc, oldIndex: -1, newIndex: i }));

// ============================================================ القراءة
async function fetchQueryDocs(q) {
  const sq = serializeQuery(q);
  const key = `q:${JSON.stringify(sq)}`;
  try {
    let all = []; let cur = sq; let seq = null;
    for (;;) {
      const r = await call({ op: 'query', q: cur });
      if (seq === null && Number.isInteger(r.seq)) seq = r.seq;
      all = all.concat(r.docs);
      if (!r.next) break;
      const remaining = sq.limit ? sq.limit - all.length : null;
      if (remaining !== null && remaining <= 0) break;
      cur = { ...sq, start: { values: r.next, inclusive: false }, ...(remaining !== null ? { limit: remaining } : {}) };
    }
    cachePut(key, all);
    return { docs: all, fromCache: false, seq };
  } catch (e) {
    if (e.code !== 'unavailable') throw e;
    const c = await cacheGet(key);
    if (c) return { docs: c, fromCache: true, seq: null };
    throw e;
  }
}

// ⚡ تحديث جزئي للاستعلام المفتوح (onSnapshot):
// قبل كده أي تعديل من أي مستخدم في كوليكشن كان بيخلّي كل شاشة مفتوحة على الكوليكشن ده تعيد تحميل
// الاستعلام كله (مثلاً فواتير 34 يوم في الداشبورد) — مع كذا مستخدم ده بيبقى آلاف المستندات كل 15 ثانية
// لكل جهاز، والسيستم يتقل. دلوقتي بنجيب المستندات اللي اتغيرت بس ونحدّث القايمة اللي عندنا.
const typeRank = (v) => (v === null || v === undefined ? 0 : typeof v === 'boolean' || typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : 3);
function cmpVal(a, b) {
  const ta = typeRank(a); const tb = typeRank(b);
  if (ta !== tb) return ta - tb;
  if (ta === 1) return Number(a) - Number(b);
  if (ta === 2) return a < b ? -1 : a > b ? 1 : 0;
  return 0;
}
function cmpDocs(orders) {
  const key = (d, f) => (f === '__name__' ? d.p.split('/').pop() : getPath(d.d, f) ?? null);
  return (x, y) => {
    for (const o of orders) {
      const c = cmpVal(key(x, o.f), key(y, o.f));
      if (c) return o.dir === 'desc' ? -c : c;
    }
    return 0;
  };
}
const sortable = (sq) => !sq.group && !sq.start && !sq.end && !sq.limitToLast;

function deltaQuery(l) {
  if (l.kind !== 'query' || l.first || !l.prevRaw || !Number.isInteger(l.seq)) return null;
  const sq = serializeQuery(l.q);
  if (!sortable(sq)) return null;
  return { ...sq, limit: undefined, sinceSeq: l.seq };
}
function applyDelta(l, r) {
  if (!r || r.many || r.next || !Number.isInteger(r.seq)) return null;
  const sq = serializeQuery(l.q);
  const got = new Map(r.docs.map((d) => [d.p, d]));
  const changed = new Set(r.changed || []);
  const prev = l.prevRaw;
  let removed = 0;
  const merged = [];
  for (const d of prev) {
    if (got.has(d.p)) continue;
    if (changed.has(d.p)) { removed += 1; continue; } // اتمسح أو مبقاش مطابق للفلتر
    merged.push(d);
  }
  merged.push(...got.values());
  const orders = effectiveOrders(sq.filters, sq.orders);
  const cmp = cmpDocs(orders);
  let docs = merged.slice().sort(cmp);
  if (sq.limit) {
    if (prev.length >= sq.limit) {
      // القايمة كانت مليانة لحد الـ limit: فيه مستندات برّه عندنا كلها بعد «آخر واحد» القديم في الترتيب.
      // لو حاجة خرجت، أو مستند من القايمة اتغير ونزل بعد آخر واحد القديم → ممكن مستند من برّه يسبقه → تحميل كامل
      if (removed > 0) return null;
      const boundary = prev[prev.length - 1];
      const prevIds = new Set(prev.map((d) => d.p));
      if ([...got.values()].some((d) => prevIds.has(d.p) && cmp(d, boundary) > 0)) return null;
    }
    docs = docs.slice(0, sq.limit);
  }
  if (got.size || removed) cachePut(`q:${JSON.stringify(sq)}`, docs);
  return { docs, fromCache: false, seq: r.seq, unchanged: !got.size && !removed };
}
async function fetchQueryDelta(l) {
  const dq = deltaQuery(l);
  if (!dq) return null;
  return applyDelta(l, await call({ op: 'query', q: dq }));
}
async function fetchDocRaw(ref, { cache = true } = {}) {
  const key = `d:${ref.path}`;
  try {
    const r = await call({ op: 'get', paths: [ref.path] });
    const d = r.docs[0] || null;
    if (cache) cachePut(key, d ? [d] : []);
    return { d, fromCache: false };
  } catch (e) {
    if (e.code !== 'unavailable' || !cache) throw e;
    const c = await cacheGet(key);
    if (c) return { d: c[0] || null, fromCache: true };
    throw e;
  }
}
const docSnapFrom = (ref, d, fromCache) => new DocumentSnapshot(ref, d ? d.d : null, d ? d.v : null, fromCache);

export async function getDoc(ref) { const { d, fromCache } = await fetchDocRaw(ref); return docSnapFrom(ref, d, fromCache); }
export const getDocFromServer = async (ref) => { const { d } = await fetchDocRaw(ref, { cache: false }); return docSnapFrom(ref, d, false); };
export async function getDocFromCache(ref) {
  const c = await cacheGet(`d:${ref.path}`);
  if (!c) throw new FirestoreError('unavailable', 'المستند مش محفوظ على الجهاز');
  return docSnapFrom(ref, c[0] || null, true);
}
export async function getDocs(q) {
  const { docs, fromCache } = await fetchQueryDocs(q);
  const snaps = docs.map((d) => toDocSnap(d, fromCache));
  return new QuerySnapshot(q, snaps, firstChanges(snaps), fromCache);
}
export const getDocsFromServer = getDocs;
export async function getDocsFromCache(q) {
  const c = await cacheGet(`q:${JSON.stringify(serializeQuery(q))}`);
  if (!c) throw new FirestoreError('unavailable', 'الاستعلام مش محفوظ على الجهاز');
  const snaps = c.map((d) => toDocSnap(d, true));
  return new QuerySnapshot(q, snaps, firstChanges(snaps), true);
}

export const count = () => ({ kind: 'count' });
export const sum = (field) => ({ kind: 'sum', field: fieldOf(field) });
export const average = (field) => ({ kind: 'avg', field: fieldOf(field) });
class AggregateQuerySnapshot { constructor(d, q) { this._d = d; this.query = q; } data() { return { ...this._d }; } }
export async function getAggregateFromServer(q, spec) {
  const r = await call({ op: 'aggregate', q: serializeQuery(q), spec });
  return new AggregateQuerySnapshot(r.data, q);
}
export const getCountFromServer = (q) => getAggregateFromServer(q, { count: count() });

// ============================================================ الكتابة
const encodeData = (data) => {
  if (!data || typeof data !== 'object') throw new FirestoreError('invalid-argument', 'البيانات لازم تكون object');
  return encodeValue(data) || {};
};
const mkSet = (ref, data, opts) => ({ type: 'set', path: ref.path, data: encodeData(data), merge: !!(opts && (opts.merge || opts.mergeFields)) });
function mkUpdate(ref, a) {
  let obj = a[0];
  if (typeof a[0] === 'string' || a[0] instanceof FieldPath) { obj = {}; for (let i = 0; i < a.length; i += 2) obj[fieldOf(a[i])] = a[i + 1]; }
  const data = {};
  for (const k of Object.keys(obj || {})) { const e = encodeValue(obj[k]); if (e !== undefined) data[k] = e; }
  return { type: 'update', path: ref.path, data };
}
const mkDelete = (ref) => ({ type: 'delete', path: ref.path });

// 📮 صندوق التعديلات اللي ماتبعتتش (النت قاطع) — بيتحفظ على الجهاز ويتبعت لوحده
const OUTBOX_KEY = 'erp_turso_outbox_v1';
const waiting = new Map(); // id → {resolve, reject}
const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch { return []; } };
const writeOutbox = (l) => { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(l)); } catch { /* المساحة خلصت */ } };
let flushing = null;
async function flushOutbox() {
  if (flushing) return flushing;
  flushing = (async () => {
    for (let list = readOutbox(); list.length; list = readOutbox()) {
      const item = list[0];
      try {
        const r = await call({ op: 'commit', writes: item.writes, id: item.id });
        writeOutbox(readOutbox().filter((x) => x.id !== item.id));
        afterCommit(item.writes);
        waiting.get(item.id)?.resolve(r); waiting.delete(item.id);
      } catch (e) {
        if (e.code === 'unavailable' || e.code === 'permission-denied' && /تسجيل دخول/.test(e.message)) break; // لسه مفيش نت / الجلسة خلصت: تفضل محفوظة لحد ما يسجّل دخول تاني
        writeOutbox(readOutbox().filter((x) => x.id !== item.id)); // السيرفر رفضها: مش هتنجح بالإعادة
        console.error('[turso] تعديل محفوظ اترفض من السيرفر', e);
        try { window.dispatchEvent(new CustomEvent('erp:offline-write-failed', { detail: { message: e.message, paths: item.writes.map((w) => w.path) } })); } catch { /* */ }
        waiting.get(item.id)?.reject(e); waiting.delete(item.id);
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
}
export const pendingWritesCount = () => readOutbox().length;

async function commitWrites(writes, reads = null) {
  if (!writes.length && !reads?.length) return;
  const id = `${Date.now().toString(36)}-${autoId()}`;
  if (reads) { await call({ op: 'commit', writes, reads, id }); afterCommit(writes); return; }
  if (readOutbox().length) return enqueue(id, writes); // نحافظ على الترتيب
  try {
    await call({ op: 'commit', writes, id });
    afterCommit(writes);
  } catch (e) {
    if (e.code !== 'unavailable') throw e;
    return enqueue(id, writes);
  }
}
function enqueue(id, writes) {
  writeOutbox([...readOutbox(), { id, writes, at: Date.now() }]);
  // التعديل اتحفظ على الجهاز: الشاشة تكمل شغلها على طول (البيع وقت قطع النت مايقفش مستني)،
  // وبيتبعت لوحده لما النت يرجع. لو السيرفر رفضه بعدين بيطلع تنبيه (erp:offline-write-failed).
  setTimeout(() => { flushOutbox(); }, 0);
  return Promise.resolve();
}

export async function setDoc(ref, data, opts) { await commitWrites([mkSet(ref, data, opts)]); }
export async function addDoc(coll, data) { const ref = doc(coll); await commitWrites([mkSet(ref, data)]); return ref; }
export async function updateDoc(ref, ...a) { await commitWrites([mkUpdate(ref, a)]); }
export async function deleteDoc(ref) { await commitWrites([mkDelete(ref)]); }

export function writeBatch() {
  const writes = []; let done = false;
  const b = {
    set(ref, data, opts) { writes.push(mkSet(ref, data, opts)); return b; },
    update(ref, ...a) { writes.push(mkUpdate(ref, a)); return b; },
    delete(ref) { writes.push(mkDelete(ref)); return b; },
    async commit() { if (done) throw new FirestoreError('failed-precondition', 'الـ batch اتنفذ قبل كده'); done = true; await commitWrites(writes); },
  };
  return b;
}

export async function runTransaction(_db, fn, opts = {}) {
  const max = opts.maxAttempts || 5;
  for (let attempt = 1; ; attempt += 1) {
    const reads = new Map(); const writes = [];
    const tx = {
      async get(ref) {
        const { d } = await fetchDocRaw(ref, { cache: false });
        if (!reads.has(ref.path)) reads.set(ref.path, d ? d.v : null);
        return docSnapFrom(ref, d, false);
      },
      set(ref, data, o) { writes.push(mkSet(ref, data, o)); return tx; },
      update(ref, ...a) { writes.push(mkUpdate(ref, a)); return tx; },
      delete(ref) { writes.push(mkDelete(ref)); return tx; },
    };
    const result = await fn(tx);
    try {
      await commitWrites(writes, [...reads].map(([path, ver]) => ({ path, ver })));
      return result;
    } catch (e) {
      if (e.code === 'aborted' && attempt < max) { await new Promise((r) => setTimeout(r, 30 * attempt + Math.random() * 60)); continue; }
      throw e;
    }
  }
}

// ============================================================ التحديث اللحظي
const listeners = new Set();
let listenerSeq = 0;
let lastSeq = null; let pollTimer = null; let polling = false;
const parentOfPath = (p) => p.split('/').slice(0, -1).join('/');
const collOfParent = (p) => p.split('/').pop();
const affects = (l, parents) => parents.some((p) => (l.group ? collOfParent(p) === l.group : p === l.parent));

function afterCommit(writes) {
  const parents = [...new Set(writes.map((w) => parentOfPath(w.path)))];
  for (const l of listeners) if (affects(l, parents)) refreshListener(l);
  notifyLocalChange();
}

async function refreshListener(l) {
  if (!l.active) return;
  if (l.busy) { l.again = true; return; }
  l.busy = true;
  try {
    if (l.kind === 'doc') {
      const { d, fromCache } = await fetchDocRaw(l.ref);
      const sig = d ? `${d.v}` : 'x';
      if (l.first || sig !== l.sig) { l.sig = sig; l.first = false; if (l.active) l.next(docSnapFrom(l.ref, d, fromCache)); }
    } else {
      let res = null;
      if (!l.first) { try { res = await fetchQueryDelta(l); } catch (e) { if (e.code === 'unavailable') throw e; res = null; } }
      if (!res) res = await fetchQueryDocs(l.q);
      deliverQuery(l, res);
    }
  } catch (e) {
    if (l.active && e.code !== 'unavailable') { l.error?.(e); }
  } finally {
    l.busy = false;
    if (l.again) { l.again = false; refreshListener(l); }
  }
}

function deliverQuery(l, res) {
  if (res.unchanged) { l.seq = res.seq; return; }
  const { docs, fromCache } = res;
  l.seq = res.seq ?? null;
  l.prevRaw = fromCache ? null : docs;
  const snaps = docs.map((d) => toDocSnap(d, fromCache));
  const prev = l.prev || new Map(); const prevOrder = l.prevOrder || [];
  const changes = [];
  if (l.first) changes.push(...firstChanges(snaps));
  else {
    const nowIds = new Set(snaps.map((s) => s.id));
    // ⚡ indexOf جوه اللوب كان O(n²): قايمة 5000 مستند = 25 مليون عملية في كل تحديث (المتصفح يهنّج)
    const prevIdx = new Map(prevOrder.map((id, i) => [id, i]));
    prevOrder.forEach((id, i) => { if (!nowIds.has(id)) changes.push({ type: 'removed', doc: new QueryDocumentSnapshot(docFromPath(prev.get(id).path), prev.get(id).raw, prev.get(id).v), oldIndex: i, newIndex: -1 }); });
    snaps.forEach((s, i) => {
      const old = prev.get(s.id);
      const oi = prevIdx.get(s.id);
      if (!old) changes.push({ type: 'added', doc: s, oldIndex: -1, newIndex: i });
      else if (old.v !== s._ver || oi !== i) changes.push({ type: 'modified', doc: s, oldIndex: oi, newIndex: i });
    });
  }
  l.prev = new Map(snaps.map((s) => [s.id, { v: s._ver, raw: s._raw, path: s.ref.path }]));
  l.prevOrder = snaps.map((s) => s.id);
  if ((l.first || changes.length) && l.active) { l.first = false; l.next(new QuerySnapshot(l.q, snaps, changes, fromCache)); }
}

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
// 💤 لو محدش لمس الجهاز: بعد 5 دقايق التحديث يبقى كل دقيقة، وبعد 30 دقيقة يقف خالص لحد أول حركة
// (عشان الشاشات المفتوحة طول اليوم ماتستهلكش حد الطلبات المجاني على Vercel)
let lastActivity = Date.now();
const IDLE_SLOW_MS = 5 * 60000; const IDLE_STOP_MS = 30 * 60000;
// 📉 تحديث متكيّف: كل مرة السيرفر يقول «مفيش جديد» الفترة بتزيد شوية (15 → 20 → 25… لحد 45 ثانية)،
// وأول ما يجي تغيير أو المستخدم يحفظ حاجة بترجع للسرعة العادية. بيقلل الطلبات في الأوقات الهادية لحوالي النص.
let quietPolls = 0;
const nextDelay = () => {
  if (Date.now() - lastActivity > IDLE_SLOW_MS) return Math.max(POLL_MS, 60000);
  return Math.min(POLL_MS * 3, POLL_MS + Math.floor(quietPolls / 2) * Math.round(POLL_MS / 3));
};
// 🔁 تابات المتصفح بتبلّغ بعض: لما تاب يحفظ حاجة، التابات التانية بتحدّث على طول من غير ما تستنى دورها
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('erp-sync') : null;
export function notifyLocalChange() {
  quietPolls = 0;
  try { bc?.postMessage({ t: 'changed', at: Date.now() }); } catch { /* */ }
}
if (bc) bc.onmessage = (e) => { if (e.data?.t === 'changed' && listeners.size && !hidden()) { quietPolls = 0; if (pollTimer) clearTimeout(pollTimer); polling = true; poll(); } };
async function poll() {
  pollTimer = null;
  if (!listeners.size) { polling = false; return; }
  if (hidden() || Date.now() - lastActivity > IDLE_STOP_MS) { polling = false; return; } // بيرجع مع أول حركة / لما الشاشة تتفتح
  try {
    if (readOutbox().length) flushOutbox();
    if (lastSeq === null) { lastSeq = (await call({ op: 'changes', since: -1 })).seq; }
    else {
      // ⚡ طلب واحد: اللي اتغير + التحديث الجزئي لكل الاستعلامات المفتوحة (بدل طلب لكل شاشة)
      const queries = [];
      for (const l of listeners) {
        if (!l.active || l.busy) continue;
        const dq = deltaQuery(l);
        if (dq) queries.push({ key: l.key, q: dq });
      }
      const r = await call({ op: 'sync', since: lastSeq, queries });
      lastSeq = r.seq;
      quietPolls = r.reset || r.parents?.length ? 0 : quietPolls + 1;
      if (r.reset) listeners.forEach(refreshListener);
      else if (r.parents.length) {
        for (const l of listeners) {
          if (!affects(l, r.parents)) continue;
          const raw = r.results?.[l.key];
          const res = raw && !l.busy && l.active ? applyDelta(l, raw) : null;
          if (res) deliverQuery(l, res); else refreshListener(l);
        }
      }
    }
  } catch { /* النت قاطع: نحاول تاني */ }
  pollTimer = setTimeout(poll, nextDelay());
}
function ensurePolling() {
  if (polling) return;
  polling = true;
  pollTimer = setTimeout(poll, 0);
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { flushOutbox(); listeners.forEach(refreshListener); });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
    if (!hidden() && listeners.size) { if (pollTimer) clearTimeout(pollTimer); polling = true; poll(); }
  });
  const wake = () => {
    const wasStopped = Date.now() - lastActivity > IDLE_STOP_MS;
    lastActivity = Date.now();
    if (wasStopped && listeners.size && !polling) { polling = true; poll(); }
  };
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach((ev) => window.addEventListener(ev, wake, { passive: true, capture: true }));
  setTimeout(() => { if (readOutbox().length) flushOutbox(); }, 1500);
  setInterval(() => { if (readOutbox().length) flushOutbox(); }, 20000);
}

export function onSnapshot(ref, ...args) {
  let i = 0;
  if (args[0] && typeof args[0] === 'object' && typeof args[0].next !== 'function' && typeof args[0] !== 'function') i = 1; // options
  let next; let error;
  if (typeof args[i] === 'function') { next = args[i]; error = args[i + 1]; } else { next = (s) => args[i]?.next?.(s); error = (e) => args[i]?.error?.(e); }
  const isDoc = ref?.type === 'document';
  const l = {
    key: `l${++listenerSeq}`, active: true, first: true, next, error: typeof error === 'function' ? error : null,
    kind: isDoc ? 'doc' : 'query', ref: isDoc ? ref : null, q: isDoc ? null : ref,
    parent: isDoc ? parentOfPath(ref.path) : (ref._group ? null : (ref._parent ?? ref.path)), group: isDoc ? null : ref._group || null,
  };
  listeners.add(l);
  refreshListener(l);
  ensurePolling();
  return () => { l.active = false; listeners.delete(l); };
}
export const onSnapshotsInSync = (_db, cb) => { const t = setTimeout(cb, 0); return () => clearTimeout(t); };
export const snapshotEqual = (a, b) => a === b;

/** 🔎 بحث مباشر على السيرفر بأي جزء من الاسم/السيريال/التليفون (من غير searchTokens) */
export async function tursoSearch(coll, text, opts = {}) {
  const r = await call({ op: 'search', s: { coll, text, ...opts } });
  return r.docs.map((d) => toDocSnap(d, false));
}

/** حالة الاتصال بـ Turso (للتشخيص) */
export async function tursoPing() { return call({ op: 'ping' }); }

/** للتجارب: دورة تحديث فورية (بدل استنى 15 ثانية) */
export async function __pollNow() { if (pollTimer) clearTimeout(pollTimer); polling = true; await poll(); }
