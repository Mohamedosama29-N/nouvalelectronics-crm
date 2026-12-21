// 🚪 معالج طلبات الداتا بيز (بيستخدمه api/db.js على Vercel، وvite.config.js وقت التشغيل المحلي).
// المتغيرات (على السيرفر بس — من غير VITE_ عشان ماتوصلش للمتصفح أبداً):
//   TURSO_DATABASE_URL   libsql://xxxx.turso.io   (أو file:local.db للتجربة على جهازك)
//   TURSO_AUTH_TOKEN     توكن الداتا بيز من Turso
//   SESSION_SECRET       (اختياري) مفتاح توقيع جلسات الدخول — لو مش موجود بيتعمل من TURSO_AUTH_TOKEN
//   FIREBASE_SERVICE_ACCOUNT (اختياري) JSON حساب الخدمة — لإشعارات الموبايل (Push)
import { viewWarehouseOf } from '../src/utils/branch.js';
import { changes, commit, DbError, ensureSchema, getDocs, kvGet, kvSet, runAggregate, runQuery, topColl } from './dbCore.js';
import { createHash } from 'node:crypto';
import { createTursoClient } from './turso.js';
import { verifySession } from './session.js';
import { authorizePublic, forgetEmployee, isPublicGet, loadEmployee, makeAuthorizer } from './rules.js';
import { handleEvents } from './push.js';
import { search } from './reports.js';
import { validateWrites } from './validate.js';

let conn = null;
export async function connection(env) {
  if (conn) return conn;
  const url = env.TURSO_DATABASE_URL || '';
  if (url.startsWith('file:')) {
    const { createLocalClient } = await import('./sqliteLocal.js');
    conn = createLocalClient(url.slice(5));
  } else {
    conn = createTursoClient({ url, authToken: env.TURSO_AUTH_TOKEN });
  }
  return conn;
}

const STATUS = { 'permission-denied': 403, unauthenticated: 401, 'not-found': 404, aborted: 409, 'invalid-argument': 400, 'failed-precondition': 412, 'resource-exhausted': 429, unavailable: 503 };

// 🛡️ عزل الفروع في القراءة: قبل كده أي موظف مسجّل دخول يقدر يقرا فواتير ومصروفات كل الفروع
// (الشاشات بتفلتر، بس الطلب نفسه كان بيرجّع كل حاجة). دلوقتي الفواتير والمصروفات بترجع لفرع الموظف بس،
// إلا لو معاه «كل المخازن» أو «كل الفواتير» أو «المالية»، أو دوره محاسب/كول سنتر (محتاجين سجل العميل كامل).
const SCOPED_READS = { transactions: 'warehouseId', expenses: 'warehouseId' };
export function readScope(emp) {
  if (!emp || emp.role === 'admin' || ['accountant', 'call_center'].includes(emp.role)) return null;
  const p = emp.permissions || {};
  if (p.viewAllWarehouses || p.viewAllInvoices || p.viewFinance || p.manageFinance) return null;
  return viewWarehouseOf(emp); // «بدون فرع» + «يشوف المخزن الرئيسي» → الرئيسي (قراءة بس)
}
// 🛡️ التذاكر: تذاكر فرعك + أي تذكرة متسجلة عليك (كفني أو كمركز صيانة أو انت اللي عملتها) — نفس اللي
// شاشة التذاكر بتعرضه، بس دلوقتي متطبّق على السيرفر (قبل كده أي موظف يقدر يسحب تذاكر وتليفونات كل الفروع).
export function ticketScope(emp) {
  if (!emp || emp.role === 'admin' || ['call_center', 'accountant'].includes(emp.role)) return null;
  const p = emp.permissions || {};
  if (p.viewAllTickets || p.viewAllWarehouses) return null;
  const any = [['assignedCenter', viewWarehouseOf(emp), true], ['createdBy', emp.id]];
  if (emp.name) any.push(['assignedTechnician', emp.name]);
  if (emp.maintenanceCenter) any.push(['assignedMaintenanceCenter', emp.maintenanceCenter]);
  if (emp.role === 'maintenance_center' && emp.name) any.push(['assignedMaintenanceCenter', emp.name]);
  // مسؤول المخزن لازم يشوف التذكرة اللي مستنية قطع منه عشان يصرفها (اتكشف في اختبار المتصفح:
  // مسؤول مخزن بدر كان بيشوف طلب تذكرة من فرع تاني على إنه «التذكرة اتمسحت» ومايقدرش يوافق)
  if (['main_warehouse_manager', 'warehouse_manager'].includes(emp.role) || p.approveTransfer) any.push(['partsHold.status', 'waiting']);
  return any;
}
const getPath = (d, f) => f.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
const ticketVisible = (d, any) => any.some(([f, v, dflt]) => String(getPath(d, f) ?? (dflt ? 'main' : '')) === String(v));
// 🛡️ العملاء: البحث عن عميل بالتليفون/فتح ملفه مسموح للكل (العميل بيروح أي فرع)، لكن سحب قايمة كل العملاء
// محتاج صلاحية «عرض العملاء» — قبل كده أي موظف يقدر ينزّل كل الأسامي والتليفونات بطلب واحد.
const canListCustomers = (emp) => !emp || emp.role === 'admin' || emp.role === 'call_center' || !!(emp.permissions?.viewCustomers || emp.permissions?.manageCustomers || emp.permissions?.viewAllWarehouses);
const NARROW_OPS = new Set(['==', 'in', 'array-contains', 'array-contains-any']);
// 🛡️ بيانات الموظفين الحساسة (المرتب، الحدود…) بتظهر لإدارة المستخدمين/المالية وصاحب الحساب بس
const EMP_PRIVATE = ['salary', 'salaryHistory', 'limits', 'nationalId', 'address', 'bankAccount', 'privateNotes', 'lastLoginIp', 'loginHistory'];
const seesEmpPrivate = (emp) => !emp || emp.role === 'admin' || !!(emp.permissions?.manageUsers || emp.permissions?.manageFinance || emp.permissions?.viewFinance);

export function scopeQuery(q, emp) {
  const out = { ...(q || {}) };
  delete out.__scope;
  const wh = readScope(emp);
  const coll = out.group || topColl(out.parent);
  const isTop = out.group || String(out.parent || '').split('/').filter(Boolean).length === 1;
  if (wh && SCOPED_READS[coll] && isTop) out.__scope = { f: SCOPED_READS[coll], v: wh };
  if (coll === 'tickets' && isTop) { const any = ticketScope(emp); if (any) out.__scope = { any }; }
  if (coll === 'customers' && isTop && !canListCustomers(emp)) {
    // مسموح: بحث بفلتر (تليفون/اسم/كلمات بحث)، أو «آخر 10 عملاء» من غير تقليب صفحات. ممنوع: سحب القايمة كلها.
    const narrow = (out.filters || []).some((f) => NARROW_OPS.has(f?.op) || (f?.f === 'phone' && String(f?.v || '').replace(/\D/g, '').length >= 4));
    const smallPeek = !out.start && !out.end && Number(out.limit) > 0 && Number(out.limit) <= 10;
    if (!narrow && !smallPeek) throw new DbError('permission-denied', 'مش عندك صلاحية «عرض العملاء» — دوّر على العميل بالتليفون');
    out.limit = Math.min(Number(out.limit) || 50, 50);
  }
  return out;
}
/** فلترة نتيجة نصية ({"docs":[...]}) حسب صلاحيات الموظف: عزل الفروع + إخفاء بيانات الموظفين الحساسة */
export function filterResult(json, emp) {
  const wh = readScope(emp);
  const tScope = ticketScope(emp);
  const hidePriv = !seesEmpPrivate(emp);
  if (!wh && !tScope && !hidePriv) return json;
  if (!json.includes('"p":"')) return json;
  const needs = (wh && (json.includes('"p":"transactions/') || json.includes('"p":"expenses/')))
    || (tScope && json.includes('"p":"tickets/'))
    || (hidePriv && json.includes('"p":"employees/'));
  if (!needs) return json;
  const r = JSON.parse(json);
  const fix = (arr) => (arr || []).filter((d) => {
    const segs = String(d.p).split('/');
    if (segs.length !== 2 || !d.d) return true;
    const f = SCOPED_READS[segs[0]];
    if (wh && f && (d.d[f] || 'main') !== wh) return false;
    if (tScope && segs[0] === 'tickets' && !ticketVisible(d.d, tScope)) return false;
    if (hidePriv && segs[0] === 'employees' && segs[1] !== emp.id) EMP_PRIVATE.forEach((k) => { delete d.d[k]; });
    return true;
  });
  if (Array.isArray(r.docs)) r.docs = fix(r.docs);
  if (r.results) for (const k of Object.keys(r.results)) if (r.results[k]?.docs) r.results[k].docs = fix(r.results[k].docs);
  return JSON.stringify(r);
}
const scopeGet = filterResult;

async function throttlePublic(c, ip) {
  const hour = Math.floor(Date.now() / 3600000); const day = Math.floor(Date.now() / 86400000);
  const kIp = `pubreq:${createHash('sha256').update(String(ip || 'unknown')).digest('hex').slice(0, 24)}:${hour}`;
  const kAll = `pubreq:all:${day}`;
  const [nIp, nAll] = [Number(await kvGet(c, kIp)) || 0, Number(await kvGet(c, kAll)) || 0];
  if (nIp >= 5) throw new DbError('resource-exhausted', 'طلبات كتير من نفس الجهاز — حاول كمان ساعة أو كلّمنا تليفونيًا');
  if (nAll >= 300) throw new DbError('resource-exhausted', 'استقبال الطلبات أونلاين واقف النهارده — كلّمنا تليفونيًا');
  await kvSet(c, kIp, nIp + 1, 3600000);
  await kvSet(c, kAll, nAll + 1, 86400000);
}

/** الموظف من التذكرة (أو null لو مفيش / منتهية / الحساب موقوف) */
export async function sessionEmployee(c, authHeader, env) {
  const token = /^Bearer\s+(.+)$/i.exec(authHeader || '')?.[1];
  const s = token ? verifySession(token, env) : null;
  if (!s) return null;
  const emp = await loadEmployee(c, s.sub);
  if (!emp || emp.isDisabled) return null;
  if ((emp.sessionsRevokedAt || 0) > s.iat * 1000) return null; // «اقفل كل الجلسات»
  return emp;
}

/** body (object) + header Authorization → { status, body (string) } */
export async function handleDbRequest(body, authHeader, env = process.env, ctx = {}) {
  try {
    const c = await connection(env);
    await ensureSchema(c);
    const b = body || {};
    if (b.op === 'ping') return ok('{"ok":true}');
    const emp = env.TURSO_API_AUTH === 'off' ? { id: 'test', role: 'admin', name: 'test' } : await sessionEmployee(c, authHeader, env);
    if (!emp) {
      // صفحات العملاء العامة بس (تقييم / حجز)
      if (b.op === 'get' && (b.paths || []).length === 1 && isPublicGet(String(b.paths[0]))) return ok(await getDocs(c, [String(b.paths[0])]));
      if (b.op === 'commit' && !(b.reads || []).length) {
        // 🛡️ صفحة الحجز أونلاين من غير دخول كانت تقبل طلبات بلا حد (أي حد يقدر يغرق السيستم بطلبات وهمية
        // ويستهلك حصة الكتابة المجانية). دلوقتي: 5 طلبات حجز لكل جهاز/IP في الساعة و300 في اليوم للسيستم كله.
        if ((b.writes || []).some((w) => String(w.path || '').startsWith('serviceRequests/'))) await throttlePublic(c, ctx.ip);
        const r = await commit(c, { writes: b.writes || [], id: b.id || null }, { authorize: authorizePublic });
        return ok(JSON.stringify({ ok: true, seq: r.seq }));
      }
      throw new DbError('unauthenticated', 'لازم تسجيل دخول صالح');
    }
    switch (b.op) {
      case 'get': return ok(scopeGet(await getDocs(c, (b.paths || []).map(String)), emp));
      case 'query': return ok(filterResult(await runQuery(c, scopeQuery(b.q, emp)), emp));
      case 'aggregate': return ok(JSON.stringify({ data: await runAggregate(c, scopeQuery(b.q, emp), b.spec || {}) }));
      case 'commit': {
        await validateWrites(c, b.writes || [], emp, env);
        const r = await commit(c, { writes: b.writes || [], reads: b.reads || [], id: b.id || null }, { authorize: makeAuthorizer(emp), actor: emp });
        if (r.events?.length) {
          const p = handleEvents(c, r.events).catch((e) => console.error('[events]', e));
          if (ctx.waitUntil) ctx.waitUntil(p); else await Promise.race([p, new Promise((res) => setTimeout(res, 2500))]);
        }
        (b.writes || []).forEach((w) => { if (w.path?.startsWith('employees/')) forgetEmployee(w.path.split('/')[1]); });
        return ok(JSON.stringify({ ok: true, seq: r.seq, duplicate: r.duplicate || undefined }));
      }
      case 'search': { // 🔎 بحث مباشر بالاسم/السيريال/التليفون (من غير فهارس)
        const sc = b.s || {};
        if (sc.coll === 'customers' && !canListCustomers(emp) && String(sc.text || '').replace(/\D/g, '').length < 7) throw new DbError('permission-denied', 'مش عندك صلاحية «عرض العملاء» — دوّر بالتليفون كامل');
        const rows = await search(c, sc);
        return ok(filterResult(`{"docs":[${rows.map((r) => `{"p":${JSON.stringify(r.path)},"v":${r.ver},"d":${r.data}}`).join(',')}]}`, emp));
      }
      case 'changes': return ok(JSON.stringify(await changes(c, Number.isFinite(Number(b.since)) ? Number(b.since) : -1)));
      case 'sync': {
        // ⚡ طلب واحد كل دورة تحديث: «إيه اللي اتغير» + التحديث الجزئي لكل الاستعلامات المفتوحة اللي اتأثرت.
        // قبل كده كل شاشة مفتوحة كانت بتبعت طلب لوحدها (= استدعاء Vercel لكل واحد) بعد كل تعديل.
        const since = Number.isFinite(Number(b.since)) ? Number(b.since) : -1;
        const ch = await changes(c, since);
        const parents = new Set(ch.parents);
        const qs = ch.reset ? [] : (Array.isArray(b.queries) ? b.queries : []).slice(0, 40)
          .filter((x) => x && x.q && !x.q.group && Number.isInteger(x.q.sinceSeq) && parents.has(String(x.q.parent)));
        // نتايج runQuery نص JSON جاهز، فبنركّبها في الرد من غير ما نفكها ونرجع نعملها
        const outs = (await Promise.all(qs.map((x) => runQuery(c, scopeQuery(x.q, emp)).then((t) => [x.key, t]).catch(() => null)))).filter(Boolean);
        const results = outs.map(([k, t]) => `${JSON.stringify(String(k))}:${t}`).join(',');
        return ok(filterResult(`${JSON.stringify(ch).slice(0, -1)},"results":{${results}}}`, emp));
      }
      default: throw new DbError('invalid-argument', `عملية غير معروفة: ${b.op}`);
    }
  } catch (e) {
    return fail(e);
  }
}
export function fail(e) {
  const code = e?.code && STATUS[e.code] ? e.code : 'internal';
  if (code === 'internal') console.error('[db]', e);
  return { status: STATUS[code] || 500, body: JSON.stringify({ error: { code, message: String(e?.message || e) } }) };
}
export const ok = (body) => ({ status: 200, body });
