// 🧠 قلب قاعدة البيانات على Turso: جدول واحد للمستندات بنفس شكل Firestore
// (collection/id + JSON)، وترجمة استعلامات Firestore لـ SQL.
import { PROJECTION_SCHEMA, backfillProjections } from './projections.js';
import { isLegacyHash, wrapLegacyHash } from './session.js';
import { applyUpdate, effectiveOrders, isTs, mergeDeep, resolveOps, TS_PREFIX, tsFromMillis } from '../src/firebase/turso/wire.js';
import { isBusy } from './turso.js';

export class DbError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// الحقول اللي عليها أكتر استعلامات في السيستم → فهرس لكل واحد (أسرع وبيقلل الـ rows read في Turso)
export const INDEXED_FIELDS = [
  'timestamp', 'warehouseId', 'createdAt', 'isDeleted', 'date', 'serialNumber', 'status', 'phone',
  'updatedAt', 'type', 'productId', 'customerPhone', 'ticketId', 'name', 'assignedCenter', 'mainFaultId', 'code', 'lastPaymentAt', 'stockNegative',
];

// eslint-disable-next-line no-control-regex -- مقصود: بنرفض أي حروف تحكم في اسم الحقل
const SAFE_FIELD = /^[^'"`\\\u0000-\u001f]+$/;
const jp = (field) => {
  if (!SAFE_FIELD.test(field) || field.length > 200) throw new DbError('invalid-argument', `اسم حقل غير مسموح: ${field}`);
  return `$${field.split('.').map((s) => `."${s}"`).join('')}`;
};
const expr = (field) => (field === '__name__' ? 'id' : `json_extract(data, '${jp(field)}')`);
const typ = (field) => `json_type(data, '${jp(field)}')`;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS docs (
     path TEXT PRIMARY KEY, parent TEXT NOT NULL, coll TEXT NOT NULL, id TEXT NOT NULL,
     data TEXT NOT NULL, ver INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS docs_parent_id ON docs(parent, id)',
  'CREATE INDEX IF NOT EXISTS docs_coll_id ON docs(coll, id)',
  'CREATE INDEX IF NOT EXISTS docs_seq ON docs(seq)',
  'CREATE TABLE IF NOT EXISTS tombstones (path TEXT PRIMARY KEY, parent TEXT NOT NULL, seq INTEGER NOT NULL, deleted_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS tomb_seq ON tombstones(seq)',
  'CREATE TABLE IF NOT EXISTS commits (id TEXT PRIMARY KEY, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)',
  "INSERT OR IGNORE INTO meta (k, v) VALUES ('seq', '0'), ('purged_seq', '0'), ('schema', '1')",
  // 🧾 مين عدّل إيه (كل عملية حفظ) + جداول السيرفر الداخلية (مش بتظهر للمتصفح أبداً)
  'CREATE TABLE IF NOT EXISTS audit_log (seq INTEGER NOT NULL, at INTEGER NOT NULL, emp TEXT, name TEXT, summary TEXT)',
  'CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at)',
  'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)',
  'CREATE TABLE IF NOT EXISTS snapshots (day TEXT NOT NULL, coll TEXT NOT NULL, part INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL, gz TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (day, coll, part))',
  ...INDEXED_FIELDS.map((f) => `CREATE INDEX IF NOT EXISTS ix_${f.replace(/\W/g, '_')} ON docs(parent, ${expr(f)}, id)`),
];

const schemaReady = new WeakMap();
export async function ensureSchema(conn) {
  if (!schemaReady.has(conn)) {
    schemaReady.set(conn, conn.batch([...SCHEMA, ...PROJECTION_SCHEMA]).then(() => backfillProjections(conn)).catch((e) => { schemaReady.delete(conn); throw e; }));
  }
  return schemaReady.get(conn);
}

// ---------------------------------------------------------------- paths
export function splitPath(path) {
  const segs = String(path || '').split('/').filter(Boolean);
  if (!segs.length || segs.length % 2 !== 0) throw new DbError('invalid-argument', `مسار مستند غير صحيح: ${path}`);
  return { parent: segs.slice(0, -1).join('/'), coll: segs[segs.length - 2], id: segs[segs.length - 1] };
}
const checkCollPath = (p) => {
  const segs = String(p || '').split('/').filter(Boolean);
  if (!segs.length || segs.length % 2 !== 1) throw new DbError('invalid-argument', `مسار collection غير صحيح: ${p}`);
  return segs.join('/');
};

// ---------------------------------------------------------------- query → SQL
// قيمة مخزنة → قيمة SQL للمقارنة (json_extract بيرجع true/false كـ 1/0)
const sqlVal = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v && typeof v === 'object' ? JSON.stringify(v) : v);
const idOf = (v) => (v && typeof v === 'object' && '__ref' in v ? String(v.__ref).split('/').pop() : String(v));

function filterSql(w, args) {
  const { f, op } = w; const v = w.v;
  if (f === '__name__') {
    if (op === 'in' || op === 'not-in') { const ids = (v || []).map(idOf); if (!ids.length) return op === 'in' ? '0' : '1'; args.push(...ids); return `id ${op === 'in' ? 'IN' : 'NOT IN'} (${ids.map(() => '?').join(',')})`; }
    args.push(idOf(v)); return `id ${op === '==' ? '=' : op} ?`;
  }
  const e = expr(f); const t = typ(f);
  const eq = (x) => {
    if (x === null) return `${t} = 'null'`;
    if (typeof x === 'boolean') { args.push(x ? 1 : 0); return `(${e} = ? AND ${t} = '${x}')`; }
    if (typeof x === 'object') { args.push(JSON.stringify(x)); return `${e} = json(?)`; }
    args.push(x); return `${e} = ?`;
  };
  switch (op) {
    case '==': return eq(v);
    case '!=': return `(${t} IS NOT NULL AND ${t} != 'null' AND NOT ${eq(v)})`;
    case '<': case '<=': case '>': case '>=': {
      if (v === null || v === undefined) return '0';
      args.push(sqlVal(v));
      let guard = '';
      if (typeof v === 'number') guard = ` AND ${t} IN ('integer','real')`;
      else if (typeof v === 'boolean') guard = ` AND ${t} IN ('true','false')`;
      else if (isTs(v)) { guard = op[0] === '>' ? ` AND ${e} < '${TS_PREFIX.slice(0, -1)};'` : ` AND ${e} >= '${TS_PREFIX}'`; }
      else if (typeof v === 'string') guard = ` AND ${t} = 'text'`;
      return `(${e} ${op} ?${guard})`;
    }
    case 'in': case 'not-in': {
      const list = Array.isArray(v) ? v : [];
      const parts = []; const plain = list.filter((x) => x !== null);
      if (plain.length) { args.push(...plain.map(sqlVal)); parts.push(`${e} IN (${plain.map(() => '?').join(',')})`); }
      if (list.some((x) => x === null)) parts.push(`${t} = 'null'`);
      const any = parts.length ? `(${parts.join(' OR ')})` : '0';
      return op === 'in' ? any : `(${t} IS NOT NULL AND ${t} != 'null' AND NOT ${any})`;
    }
    case 'array-contains': args.push(sqlVal(v)); return `(${t} = 'array' AND EXISTS (SELECT 1 FROM json_each(data, '${jp(f)}') WHERE value = ?))`;
    case 'array-contains-any': {
      const list = (Array.isArray(v) ? v : []).filter((x) => x !== null);
      if (!list.length) return '0';
      args.push(...list.map(sqlVal));
      return `(${t} = 'array' AND EXISTS (SELECT 1 FROM json_each(data, '${jp(f)}') WHERE value IN (${list.map(() => '?').join(',')})))`;
    }
    default: throw new DbError('invalid-argument', `عملية غير مدعومة: ${op}`);
  }
}

// مؤشر (startAfter/startAt/endAt/endBefore) → شرط مقارنة صفوف
function cursorSql(orders, cur, isStart, args) {
  const vals = cur.values || [];
  const n = Math.min(vals.length, orders.length);
  if (!n) return null;
  const ors = [];
  for (let i = 0; i < n; i += 1) {
    const ands = [];
    for (let j = 0; j < i; j += 1) { const o = orders[j]; args.push(o.f === '__name__' ? idOf(vals[j]) : sqlVal(vals[j])); ands.push(`${expr(o.f)} = ?`); }
    const o = orders[i]; const asc = o.dir === 'asc';
    const last = i === n - 1;
    const forward = isStart ? asc : !asc; // بعد المؤشر في اتجاه الترتيب
    let cmp = forward ? '>' : '<';
    if (last && cur.inclusive) cmp += '=';
    args.push(o.f === '__name__' ? idOf(vals[i]) : sqlVal(vals[i]));
    ands.push(`${expr(o.f)} ${cmp} ?`);
    ors.push(`(${ands.join(' AND ')})`);
  }
  return `(${ors.join(' OR ')})`;
}

const MAX_PAGE_ROWS = 5000;
const MAX_PAGE_BYTES = 3_000_000; // حد Vercel للرد 4.5MB

export function buildQuery(q, { select = 'path, id, data, ver', countOnly = false } = {}) {
  const args = [];
  const where = [];
  if (q.group) { where.push('coll = ?'); args.push(String(q.group)); } else { where.push('parent = ?'); args.push(checkCollPath(q.parent)); }
  const filters = q.filters || [];
  for (const w of filters) where.push(filterSql(w, args));
  // 🛡️ عزل الفروع على السيرفر (بيتحط من handler.js بس، مش من المتصفح)
  if (q.__scope) {
    // any: أي شرط منهم يكفي (مثلاً تذكرة فرعي أو تذكرة متسجلة باسمي كفني/مركز)
    const conds = q.__scope.any || [[q.__scope.f, q.__scope.v, true]];
    where.push(`(${conds.map(([f, v, dflt]) => { args.push(String(v)); return dflt ? `COALESCE(${expr(f)}, 'main') = ?` : `${expr(f)} = ?`; }).join(' OR ')})`);
  }
  // ⚡ تحديث جزئي: المستندات اللي اتغيرت بعد رقم معيّن بس
  if (Number.isInteger(q.sinceSeq) && q.sinceSeq >= 0) { where.push('seq > ?'); args.push(q.sinceSeq); }
  let orders = effectiveOrders(filters, q.orders || []);
  for (const o of orders) if (o.f !== '__name__') where.push(`${typ(o.f)} IS NOT NULL`); // زي Firestore: orderBy بيستبعد اللي مافيهوش الحقل
  const flip = !!q.limitToLast;
  if (q.start) { const c = cursorSql(orders, q.start, true, args); if (c) where.push(c); }
  if (q.end) { const c = cursorSql(orders, { ...q.end, inclusive: q.end.inclusive }, false, args); if (c) where.push(c); }
  if (flip) orders = orders.map((o) => ({ ...o, dir: o.dir === 'asc' ? 'desc' : 'asc' }));
  const orderSql = orders.map((o) => `${expr(o.f)} ${o.dir === 'desc' ? 'DESC' : 'ASC'}`).join(', ');
  const lim = Number.isInteger(q.limit) && q.limit > 0 ? q.limit : null;
  if (countOnly) return { sql: `SELECT 1 FROM docs WHERE ${where.join(' AND ')}${lim ? ` LIMIT ${lim}` : ''}`, args, orders };
  const pageLim = Math.min(lim ?? MAX_PAGE_ROWS + 1, MAX_PAGE_ROWS + 1);
  return { sql: `SELECT ${select} FROM docs WHERE ${where.join(' AND ')} ORDER BY ${orderSql} LIMIT ${pageLim}`, args, orders, lim, flip };
}

// 🙈 حقول سرية عمرها ما بتطلع للمتصفح (الباسورد، مفتاح التحقق بخطوتين...)
const MONEY_FIELDS = {
  tickets: ['totalPaid', 'totalCost', 'remaining', 'estimatedCost', 'grandTotal', 'taxAmount', 'feesTotal'],
  transactions: ['finalTotal', 'total', 'totalPaid', 'remaining', 'subtotal', 'discountAmount', 'taxAmount'],
  inventory: ['price', 'cost', 'quantity', 'minStock'],
  expenses: ['amount'],
};
export const REDACT = { employees: ['pass', 'totpSecret', 'totpPending'] };
// collections داخلية: لا قراءة ولا كتابة من المتصفح
export const HIDDEN = new Set(['password_resets', 'loginThrottle', 'authLinks']);
export const topColl = (path) => String(path || '').split('/').filter(Boolean)[0] || '';
function redact(path, data) {
  const keys = REDACT[topColl(path)];
  if (!keys || !keys.some((k) => data.includes(`"${k}"`))) return data;
  const d = JSON.parse(data); keys.forEach((k) => { delete d[k]; });
  return JSON.stringify(d);
}
const rowJson = (r) => `{"p":${JSON.stringify(r.path)},"v":${r.ver},"d":${redact(r.path, r.data)}}`;

/** بيرجع نص JSON جاهز: {"docs":[...],"next":[...]?} — next معناها فيه باقي (العميل بيكمل لوحده) */
export async function runQuery(conn, q) {
  if (HIDDEN.has(q.group || topColl(q.parent))) throw new DbError('permission-denied', 'غير مسموح');
  const { sql, args, orders, lim, flip } = buildQuery(q);
  // ⚡ رقم آخر تعديل بيتقرا قبل البيانات: أي تعديل بعده هيظهر في التحديث الجزئي الجاي
  const delta = Number.isInteger(q.sinceSeq) && q.sinceSeq >= 0 && !q.group;
  const stmts = [{ sql: "SELECT v FROM meta WHERE k = 'seq'", args: [] }, { sql, args }];
  if (delta) {
    stmts.push({ sql: `SELECT path FROM docs INDEXED BY docs_seq WHERE seq > ? AND parent = ?
                       UNION ALL SELECT path FROM tombstones INDEXED BY tomb_seq WHERE seq > ? AND parent = ? LIMIT 2001`, args: [q.sinceSeq, q.parent, q.sinceSeq, q.parent] });
    stmts.push({ sql: "SELECT v FROM meta WHERE k = 'purged_seq'", args: [] });
  }
  const res = await conn.batch(stmts);
  const seqNow = Number(res[0].rows[0]?.v || 0);
  const { rows } = res[1];
  let take = rows; let next = null; let bytes = 0;
  const cap = lim ?? Infinity;
  for (let i = 0; i < rows.length; i += 1) {
    bytes += rows[i].data.length + 64;
    if (i >= MAX_PAGE_ROWS || (bytes > MAX_PAGE_BYTES && i > 0)) { take = rows.slice(0, i); break; }
  }
  if (take.length < rows.length && take.length < cap && !flip) {
    const last = take[take.length - 1]; const d = JSON.parse(last.data);
    next = orders.map((o) => (o.f === '__name__' ? last.id : getField(d, o.f)));
  } else if (flip && take.length < rows.length) {
    throw new DbError('resource-exhausted', 'نتيجة limitToLast كبيرة جداً');
  }
  if (flip) take = take.slice().reverse();
  let extra = `,"seq":${seqNow}`;
  if (delta) {
    const changed = res[2].rows.map((r) => r.path);
    const purged = Number(res[3].rows[0]?.v || 0);
    const many = changed.length > 2000 || q.sinceSeq < purged;
    extra += `,"changed":${JSON.stringify(many ? [] : changed)},"many":${many}`;
  }
  return `{"docs":[${take.map(rowJson).join(',')}]${next ? `,"next":${JSON.stringify(next)}` : ''}${extra}}`;
}
const getField = (d, f) => f.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), d) ?? null;

export async function runAggregate(conn, q, spec) {
  if (HIDDEN.has(q.group || topColl(q.parent))) throw new DbError('permission-denied', 'غير مسموح');
  const { sql, args } = buildQuery(q, { countOnly: true });
  const inner = sql.replace(/^SELECT 1 /, 'SELECT data ');
  const cols = []; const out = {};
  for (const [alias, a] of Object.entries(spec || {})) {
    if (a.kind === 'count') cols.push(`COUNT(*) AS "c_${cols.length}"`);
    else {
      // 🛠️ رقم مخزّن كنص ("1500") كان بيتساب من الجمع، والفاتورة القديمة اللي من غير finalTotal
      // كانت بتتساب كمان — بينما الشاشات بتحسبها من total. دلوقتي نفس تعريف utils/money.txAmount.
      const numOf = (f) => {
        const e = `json_extract(data, '${jp(f)}')`; const t = `json_type(data, '${jp(f)}')`;
        return `(CASE WHEN ${t} IN ('integer','real') THEN ${e} WHEN ${t} = 'text' AND trim(${e}) GLOB '*[0-9]*' AND NOT trim(${e}) GLOB '*[^0-9.-]*' THEN CAST(trim(${e}) AS REAL) END)`;
      };
      const hasF = (f) => `json_type(data, '${jp(f)}') IS NOT NULL AND json_type(data, '${jp(f)}') != 'null'`;
      const valueSql = a.field === 'finalTotal'
        ? `(CASE WHEN ${hasF('finalTotal')} THEN ${numOf('finalTotal')} ELSE ${numOf('total')} END)`
        : numOf(a.field);
      const fn = a.kind === 'sum' ? 'TOTAL' : 'AVG';
      cols.push(`${fn}(${valueSql}) AS "c_${cols.length}"`);
    }
    out[alias] = cols.length - 1;
  }
  if (!cols.length) return {};
  const { rows } = await conn.execute(`SELECT ${cols.join(', ')} FROM (${inner})`, args);
  const r = rows[0] || {};
  const res = {};
  for (const [alias, i] of Object.entries(out)) res[alias] = r[`c_${i}`] ?? (spec[alias].kind === 'avg' ? null : 0);
  return res;
}

export async function getDocs(conn, paths) {
  if (paths.some((p) => HIDDEN.has(topColl(p)))) throw new DbError('permission-denied', 'غير مسموح');
  if (!paths.length) return '{"docs":[]}';
  const rows = [];
  for (let i = 0; i < paths.length; i += 500) {
    const chunk = paths.slice(i, i + 500);
    const r = await conn.execute(`SELECT path, id, data, ver FROM docs WHERE path IN (${chunk.map(() => '?').join(',')})`, chunk);
    rows.push(...r.rows);
  }
  return `{"docs":[${rows.map(rowJson).join(',')}]}`;
}

// ---------------------------------------------------------------- commit (كتابة ذرّية)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * writes: [{ type:'set'|'update'|'delete', path, data?, merge? }]
 * reads (لـ runTransaction): [{ path, ver|null }] — لو المستند اتغير من بعد القراية بيرجع aborted
 * id: رقم فريد للعملية — لو اتبعتت مرتين (النت قطع بعد الحفظ) متتنفذش تاني
 */
export async function commit(conn, { writes = [], reads = [], id = null }, { now = Date.now, authorize = null, actor = null } = {}) {
  if (writes.length > 5000) throw new DbError('invalid-argument', 'عدد كبير جداً من التعديلات في عملية واحدة');
  for (let attempt = 0; ; attempt += 1) {
    try { return await commitOnce(conn, { writes, reads, id }, now(), authorize, actor); } catch (e) {
      if (isBusy(e) && attempt < 6) { await sleep(60 * 2 ** attempt + Math.random() * 50); continue; }
      // مستند اتغير بين القراءة والكتابة (مستخدم تاني حفظ في نفس اللحظة): نعيد على طول بالحالة الجديدة
      if (e instanceof DbError && e.message === 'conflict-retry' && attempt < 12) { await sleep(Math.random() * 40 * (attempt + 1)); continue; }
      if (e instanceof DbError && e.message === 'conflict-retry') throw new DbError('aborted', 'ضغط كتير على نفس المستند — حاول تاني');
      throw e;
    }
  }
}

// ⚡ الكتابة بتتعمل على مرحلتين:
//  1) قراءة الحالة الحالية من غير قفل (طلب واحد)
//  2) طلب واحد ذرّي: BEGIN → «حارس» لكل مستند (لو نسخته اتغيرت من بعد ما قريناه الطلب كله بيفشل)
//     → الكتابات → COMMIT. لو حارس فشل بنعيد من الأول.
// قبل كده الـ transaction كانت بتمسك قفل الكتابة على الداتا بيز طول 5-6 رحلات شبكة بين Vercel وTurso،
// فأي مستخدمين بيحفظوا في نفس الوقت كانوا بيستنوا بعض ويتعاد لهم الطلب — وده من أكبر أسباب التقل.
const GUARD_SQL = "SELECT json(CASE WHEN (SELECT ver FROM docs WHERE path = ?) IS ? THEN '1' ELSE 'conflict' END) AS ok";
const DUP_SQL = "SELECT json(CASE WHEN EXISTS (SELECT 1 FROM commits WHERE id = ?) THEN 'duplicate' ELSE '1' END) AS ok";
const SEQ_SQL = "(SELECT CAST(v AS INTEGER) FROM meta WHERE k = 'seq')";

async function commitOnce(conn, args, nowMs, authorize, actor) {
  if (typeof conn.atomic !== 'function') return commitOnceTx(conn, args, nowMs, authorize, actor);
  const { writes, reads, id } = args;
  const touched = [...new Set([...writes.map((w) => w.path), ...reads.map((r) => r.path)])];
  const pre = [];
  if (id) pre.push({ sql: 'SELECT 1 AS x FROM commits WHERE id = ?', args: [String(id)] });
  for (let i = 0; i < touched.length; i += 500) {
    const chunk = touched.slice(i, i + 500);
    pre.push({ sql: `SELECT path, data, ver, created_at FROM docs WHERE path IN (${chunk.map(() => '?').join(',')})`, args: chunk });
  }
  const preRes = pre.length ? await conn.batch(pre) : [];
  if (id && preRes[0].rows.length) return { ok: true, duplicate: true };
  const state = new Map();
  for (const r of preRes.slice(id ? 1 : 0)) for (const row of r.rows) state.set(row.path, { data: JSON.parse(row.data), ver: row.ver, created: row.created_at });
    if (authorize) authorize(writes, (p) => (state.has(p) ? state.get(p).data : null));
    for (const rd of reads) {
      const cur = state.get(rd.path);
      if ((cur ? cur.ver : null) !== (rd.ver ?? null)) throw new DbError('aborted', 'المستند اتغير أثناء العملية، بنعيد المحاولة');
    }
    const nowTs = tsFromMillis(nowMs);
    const final = new Map(); // path → {data|null, ver, created}
    const cur = (p) => (final.has(p) ? final.get(p) : state.get(p) || null);
    for (const w of writes) {
      splitPath(w.path);
      const c = cur(w.path);
      if (w.type === 'delete') { final.set(w.path, { data: null, ver: c?.ver ?? null, created: null }); continue; }
      const exists = c && c.data !== null;
      let data;
      if (w.type === 'update') {
        if (!exists) throw new DbError('not-found', `مفيش مستند بالمسار ${w.path} للتعديل`);
        data = applyUpdate(c.data, w.data || {}, nowTs);
      } else if (w.merge) data = mergeDeep(exists ? c.data : {}, w.data || {}, nowTs);
      else data = resolveOps(w.data || {}, undefined, nowTs) || {};
      // 🔒 الحقول السرية (الباسورد / التحقق بخطوتين) مابتطلعش للمتصفح، فأي حفظ كامل للموظف
      // (استرجاع نسخة يدوية مثلاً) لازم يحافظ عليها بدل ما يمسحها
      const hidden = exists ? REDACT[topColl(w.path)] : null;
      if (hidden && w.type !== 'update') for (const k of hidden) if (!(k in data) && k in c.data) data[k] = c.data[k];
      // 🛡️ أي باسورد موظف بيوصل بتجزئة SHA القديمة (من شاشة الموظفين في المتصفح) بيتلف بـ scrypt قبل الحفظ
      if (topColl(w.path) === 'employees' && isLegacyHash(data.pass)) data.pass = wrapLegacyHash(data.pass);
      // 🛡️ المبالغ لازم تتخزن أرقام: «150» كنص كان بيتلزق في الجمع ("0"+"150" = "0150") وبوّظ التقارير
      const MONEY = MONEY_FIELDS[topColl(w.path)];
      if (MONEY && w.path.split('/').length === 2) for (const k of MONEY) if (typeof data[k] === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(data[k])) data[k] = Number(data[k]);
      // 🆕 رصيد بالسالب (بيع من غير نت اتزامن بعد ما الكمية خلصت، أو تعديل غلط): علامة على الصنف
      // عشان يظهر في تنبيه «أصناف رصيدها بالسالب» في المخزون بدل ما يعدّي من غير ما حد ياخد باله
      if (topColl(w.path) === 'inventory' && w.path.split('/').length === 2 && typeof data.quantity === 'number') {
        if (data.quantity < 0) data.stockNegative = true;
        else if ('stockNegative' in data) delete data.stockNegative;
      }
      final.set(w.path, { data, ver: c?.ver ?? null, created: exists ? c.created : null });
    }
    const stmts = [];
    if (id) stmts.push({ sql: DUP_SQL, args: [String(id)] });
    for (const p of touched) stmts.push({ sql: GUARD_SQL, args: [p, state.has(p) ? state.get(p).ver : null] });
    const guards = stmts.length;
    stmts.push({ sql: "UPDATE meta SET v = CAST(v AS INTEGER) + 1 WHERE k = 'seq'", args: [] });
    for (const [path, f] of final) {
      const { parent, coll, id: docId } = splitPath(path);
      if (f.data === null) {
        stmts.push({ sql: 'DELETE FROM docs WHERE path = ?', args: [path] });
        stmts.push({ sql: `INSERT OR REPLACE INTO tombstones (path, parent, seq, deleted_at) VALUES (?, ?, ${SEQ_SQL}, ?)`, args: [path, parent, nowMs] });
      } else {
        stmts.push({
          sql: `INSERT INTO docs (path, parent, coll, id, data, ver, seq, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ${SEQ_SQL}, ?, ?)
                ON CONFLICT(path) DO UPDATE SET data = excluded.data, ver = docs.ver + 1, seq = excluded.seq, updated_at = excluded.updated_at`,
          args: [path, parent, coll, docId, JSON.stringify(f.data), f.created ?? nowMs, nowMs],
        });
        stmts.push({ sql: 'DELETE FROM tombstones WHERE path = ?', args: [path] });
      }
    }
    if (actor) {
      const summary = {};
      for (const [path, f] of final) { const k = `${topColl(path)}:${f.data === null ? 'del' : state.has(path) ? 'upd' : 'new'}`; summary[k] = (summary[k] || 0) + 1; }
      stmts.push({ sql: `INSERT INTO audit_log (seq, at, emp, name, summary) VALUES (${SEQ_SQL}, ?, ?, ?, ?)`, args: [nowMs, actor.id || '', actor.name || '', JSON.stringify(summary)] });
    }
    if (id) stmts.push({ sql: 'INSERT INTO commits (id, at) VALUES (?, ?)', args: [String(id), nowMs] });
    stmts.push({ sql: "SELECT CAST(v AS INTEGER) AS seq FROM meta WHERE k = 'seq'", args: [] });
    let res;
    try { res = await conn.atomic(stmts); } catch (e) {
      if (Number.isInteger(e.step) && e.step < guards) {
        if (id && e.step === 0 && /duplicate|malformed|JSON/i.test(String(e.message)) && (await conn.execute('SELECT 1 AS x FROM commits WHERE id = ?', [String(id)])).rows.length) return { ok: true, duplicate: true };
        throw new DbError('aborted', 'conflict-retry');
      }
      throw e;
    }
    const seq = Number(res[res.length - 1].rows[0]?.seq || 0);
    if (Math.random() < 0.01) housekeeping(conn, nowMs).catch(() => {});
    // أحداث للإشعارات: تذكرة جديدة / صنف نزل لحد الطلب
    const events = [];
    for (const [path, f] of final) {
      const c = topColl(path); const before = state.get(path)?.data || null;
      if (c === 'tickets' && f.data && !before && path.split('/').length === 2) events.push({ type: 'new_ticket', path, after: f.data });
      if (c === 'inventory' && f.data && before) events.push({ type: 'inventory_update', path, before, after: f.data });
    }
    return { ok: true, seq, events };
}

async function commitOnceTx(conn, { writes, reads, id }, nowMs, authorize, actor) {
  const tx = await conn.transaction();
  try {
    if (id) {
      const d = await tx.execute('SELECT 1 AS x FROM commits WHERE id = ?', [String(id)]);
      if (d.rows.length) { await tx.rollback(); return { ok: true, duplicate: true }; }
    }
    const touched = [...new Set([...writes.map((w) => w.path), ...reads.map((r) => r.path)])];
    const state = new Map();
    for (let i = 0; i < touched.length; i += 500) {
      const chunk = touched.slice(i, i + 500);
      const r = await tx.execute(`SELECT path, data, ver, created_at FROM docs WHERE path IN (${chunk.map(() => '?').join(',')})`, chunk);
      for (const row of r.rows) state.set(row.path, { data: JSON.parse(row.data), ver: row.ver, created: row.created_at });
    }
    if (authorize) authorize(writes, (p) => (state.has(p) ? state.get(p).data : null));
    for (const rd of reads) {
      const cur = state.get(rd.path);
      if ((cur ? cur.ver : null) !== (rd.ver ?? null)) throw new DbError('aborted', 'المستند اتغير أثناء العملية، بنعيد المحاولة');
    }
    const nowTs = tsFromMillis(nowMs);
    const final = new Map(); // path → {data|null, ver, created}
    const cur = (p) => (final.has(p) ? final.get(p) : state.get(p) || null);
    for (const w of writes) {
      splitPath(w.path);
      const c = cur(w.path);
      if (w.type === 'delete') { final.set(w.path, { data: null, ver: c?.ver ?? null, created: null }); continue; }
      const exists = c && c.data !== null;
      let data;
      if (w.type === 'update') {
        if (!exists) throw new DbError('not-found', `مفيش مستند بالمسار ${w.path} للتعديل`);
        data = applyUpdate(c.data, w.data || {}, nowTs);
      } else if (w.merge) data = mergeDeep(exists ? c.data : {}, w.data || {}, nowTs);
      else data = resolveOps(w.data || {}, undefined, nowTs) || {};
      // 🔒 الحقول السرية (الباسورد / التحقق بخطوتين) مابتطلعش للمتصفح، فأي حفظ كامل للموظف
      // (استرجاع نسخة يدوية مثلاً) لازم يحافظ عليها بدل ما يمسحها
      const hidden = exists ? REDACT[topColl(w.path)] : null;
      if (hidden && w.type !== 'update') for (const k of hidden) if (!(k in data) && k in c.data) data[k] = c.data[k];
      // 🛡️ أي باسورد موظف بيوصل بتجزئة SHA القديمة (من شاشة الموظفين في المتصفح) بيتلف بـ scrypt قبل الحفظ
      if (topColl(w.path) === 'employees' && isLegacyHash(data.pass)) data.pass = wrapLegacyHash(data.pass);
      // 🛡️ المبالغ لازم تتخزن أرقام: «150» كنص كان بيتلزق في الجمع ("0"+"150" = "0150") وبوّظ التقارير
      const MONEY = MONEY_FIELDS[topColl(w.path)];
      if (MONEY && w.path.split('/').length === 2) for (const k of MONEY) if (typeof data[k] === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(data[k])) data[k] = Number(data[k]);
      // 🆕 رصيد بالسالب (بيع من غير نت اتزامن بعد ما الكمية خلصت، أو تعديل غلط): علامة على الصنف
      // عشان يظهر في تنبيه «أصناف رصيدها بالسالب» في المخزون بدل ما يعدّي من غير ما حد ياخد باله
      if (topColl(w.path) === 'inventory' && w.path.split('/').length === 2 && typeof data.quantity === 'number') {
        if (data.quantity < 0) data.stockNegative = true;
        else if ('stockNegative' in data) delete data.stockNegative;
      }
      final.set(w.path, { data, ver: c?.ver ?? null, created: exists ? c.created : null });
    }
    const seqRow = await tx.execute("SELECT v FROM meta WHERE k = 'seq'");
    const seq = Number(seqRow.rows[0]?.v || 0) + 1;
    const stmts = [];
    for (const [path, f] of final) {
      const { parent, coll, id: docId } = splitPath(path);
      if (f.data === null) {
        stmts.push({ sql: 'DELETE FROM docs WHERE path = ?', args: [path] });
        stmts.push({ sql: 'INSERT OR REPLACE INTO tombstones (path, parent, seq, deleted_at) VALUES (?, ?, ?, ?)', args: [path, parent, seq, nowMs] });
      } else {
        stmts.push({
          sql: `INSERT INTO docs (path, parent, coll, id, data, ver, seq, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
                ON CONFLICT(path) DO UPDATE SET data = excluded.data, ver = docs.ver + 1, seq = excluded.seq, updated_at = excluded.updated_at`,
          args: [path, parent, coll, docId, JSON.stringify(f.data), seq, f.created ?? nowMs, nowMs],
        });
        stmts.push({ sql: 'DELETE FROM tombstones WHERE path = ?', args: [path] });
      }
    }
    stmts.push({ sql: "UPDATE meta SET v = ? WHERE k = 'seq'", args: [String(seq)] });
    if (actor) {
      const summary = {};
      for (const [path, f] of final) { const k = `${topColl(path)}:${f.data === null ? 'del' : state.has(path) ? 'upd' : 'new'}`; summary[k] = (summary[k] || 0) + 1; }
      stmts.push({ sql: 'INSERT INTO audit_log (seq, at, emp, name, summary) VALUES (?, ?, ?, ?, ?)', args: [seq, nowMs, actor.id || '', actor.name || '', JSON.stringify(summary)] });
    }
    if (id) stmts.push({ sql: 'INSERT INTO commits (id, at) VALUES (?, ?)', args: [String(id), nowMs] });
    for (let i = 0; i < stmts.length; i += 400) await tx.batch(stmts.slice(i, i + 400));
    await tx.commit();
    if (Math.random() < 0.01) housekeeping(conn, nowMs).catch(() => {});
    // أحداث للإشعارات: تذكرة جديدة / صنف نزل لحد الطلب
    const events = [];
    for (const [path, f] of final) {
      const c = topColl(path); const before = state.get(path)?.data || null;
      if (c === 'tickets' && f.data && !before && path.split('/').length === 2) events.push({ type: 'new_ticket', path, after: f.data });
      if (c === 'inventory' && f.data && before) events.push({ type: 'inventory_update', path, before, after: f.data });
    }
    return { ok: true, seq, events };
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

async function housekeeping(conn, nowMs) {
  const cutoff = nowMs - 14 * 86400000;
  const r = await conn.execute('SELECT MAX(seq) AS s FROM tombstones WHERE deleted_at < ?', [cutoff]);
  const s = r.rows[0]?.s;
  const stmts = [{ sql: 'DELETE FROM commits WHERE at < ?', args: [nowMs - 7 * 86400000] }, { sql: 'DELETE FROM audit_log WHERE at < ?', args: [nowMs - 180 * 86400000] }, { sql: 'DELETE FROM kv WHERE exp IS NOT NULL AND exp < ?', args: [nowMs] }];
  if (s) stmts.push({ sql: 'DELETE FROM tombstones WHERE deleted_at < ?', args: [cutoff] }, { sql: "UPDATE meta SET v = ? WHERE k = 'purged_seq' AND CAST(v AS INTEGER) < ?", args: [String(s), s] });
  await conn.batch(stmts);
}

/** اللي اتغير من بعد seq معين: أسماء الـ collections بس (العميل بيعيد استعلاماته عليها) */
export async function changes(conn, since) {
  if (since < 0) { // أول مرة: آخر رقم بس
    const { rows } = await conn.execute("SELECT v FROM meta WHERE k = 'seq'");
    return { seq: Number(rows[0]?.v || 0), reset: false, parents: [] };
  }
  const [m, d, t] = await conn.batch([
    "SELECT k, v FROM meta WHERE k IN ('seq', 'purged_seq')",
    { sql: 'SELECT DISTINCT parent FROM docs INDEXED BY docs_seq WHERE seq > ?', args: [since] },
    { sql: 'SELECT DISTINCT parent FROM tombstones INDEXED BY tomb_seq WHERE seq > ?', args: [since] },
  ]);
  const meta = Object.fromEntries(m.rows.map((r) => [r.k, Number(r.v)]));
  const parents = [...new Set([...d.rows, ...t.rows].map((r) => r.parent))];
  return { seq: meta.seq || 0, reset: since > 0 && since < (meta.purged_seq || 0), parents };
}

// ---------------------------------------------------------------- نقل البيانات (سكربت الترحيل)
/**
 * docs: [{ path, data (مشفرة بـ encodeValue), createdMs?, updatedMs? }]
 * مابيكتبش فوق مستند اتعدّل من السيستم بعد النقل (ver > 0) ولا بيرجّع مستند اتمسح من السيستم.
 */
export async function importDocs(conn, docs, nowMs = Date.now()) {
  if (!docs.length) return { written: 0 };
  for (let attempt = 0; ; attempt += 1) {
    const tx = await conn.transaction();
    try {
      const seqRow = await tx.execute("SELECT v FROM meta WHERE k = 'seq'");
      const seq = Number(seqRow.rows[0]?.v || 0) + 1;
      const stmts = docs.map((d) => {
        const { parent, coll, id } = splitPath(d.path);
        return {
          sql: `INSERT INTO docs (path, parent, coll, id, data, ver, seq, created_at, updated_at)
                SELECT ?, ?, ?, ?, ?, 0, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM tombstones WHERE path = ?)
                ON CONFLICT(path) DO UPDATE SET data = excluded.data, seq = excluded.seq, updated_at = excluded.updated_at WHERE docs.ver = 0`,
          args: [d.path, parent, coll, id, JSON.stringify(d.data), seq, d.createdMs || nowMs, d.updatedMs || nowMs, d.path],
        };
      });
      stmts.push({ sql: "UPDATE meta SET v = ? WHERE k = 'seq'", args: [String(seq)] });
      let written = 0;
      for (let i = 0; i < stmts.length; i += 400) { const rs = await tx.batch(stmts.slice(i, i + 400)); written += rs.reduce((a, r) => a + (r.rowsAffected || 0), 0); }
      await tx.commit();
      return { written: written - 1 };
    } catch (e) {
      await tx.rollback();
      if (isBusy(e) && attempt < 6) { await sleep(100 * 2 ** attempt); continue; }
      throw e;
    }
  }
}

export async function countByParent(conn) {
  const { rows } = await conn.execute('SELECT parent, COUNT(*) AS n FROM docs GROUP BY parent ORDER BY parent');
  return Object.fromEntries(rows.map((r) => [r.parent, r.n]));
}

// ---------------------------------------------------------------- مساعدات للسيرفر (fn / cron)
export async function readDoc(conn, path) {
  const { rows } = await conn.execute('SELECT data, ver FROM docs WHERE path = ?', [path]);
  return rows[0] ? JSON.parse(rows[0].data) : null;
}
/** استعلام بسيط بالمساواة على حقول → [{id, path, data}] */
export async function findDocs(conn, parent, eq = {}, max = 1000) {
  const args = [parent]; const where = ['parent = ?'];
  for (const [f, v] of Object.entries(eq)) { args.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); where.push(`json_extract(data, '${jp(f)}') = ?`); }
  const { rows } = await conn.execute(`SELECT id, path, data FROM docs WHERE ${where.join(' AND ')} LIMIT ${Number(max) | 0}`, args);
  return rows.map((r) => ({ id: r.id, path: r.path, data: JSON.parse(r.data) }));
}
export async function kvGet(conn, k) {
  const { rows } = await conn.execute('SELECT v, exp FROM kv WHERE k = ?', [k]);
  if (!rows[0] || (rows[0].exp && rows[0].exp < Date.now())) return null;
  return JSON.parse(rows[0].v);
}
export async function kvSet(conn, k, v, ttlMs = null) {
  await conn.execute('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp', [k, JSON.stringify(v), ttlMs ? Date.now() + ttlMs : null]);
}
export const kvDel = (conn, k) => conn.execute('DELETE FROM kv WHERE k = ?', [k]);
