// 🚪 معالج طلبات الداتا بيز (بيستخدمه api/db.js على Vercel، وvite.config.js وقت التشغيل المحلي).
// المتغيرات (على السيرفر بس — من غير VITE_ عشان ماتوصلش للمتصفح أبداً):
//   TURSO_DATABASE_URL   libsql://xxxx.turso.io   (أو file:local.db للتجربة على جهازك)
//   TURSO_AUTH_TOKEN     توكن الداتا بيز من Turso
//   SESSION_SECRET       (اختياري) مفتاح توقيع جلسات الدخول — لو مش موجود بيتعمل من TURSO_AUTH_TOKEN
//   FIREBASE_SERVICE_ACCOUNT (اختياري) JSON حساب الخدمة — لإشعارات الموبايل (Push)
import { changes, commit, DbError, ensureSchema, getDocs, runAggregate, runQuery } from './dbCore.js';
import { createTursoClient } from './turso.js';
import { verifySession } from './session.js';
import { authorizePublic, forgetEmployee, isPublicGet, loadEmployee, makeAuthorizer } from './rules.js';
import { handleEvents } from './push.js';
import { search } from './reports.js';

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
        const r = await commit(c, { writes: b.writes || [], id: b.id || null }, { authorize: authorizePublic });
        return ok(JSON.stringify({ ok: true, seq: r.seq }));
      }
      throw new DbError('unauthenticated', 'لازم تسجيل دخول صالح');
    }
    switch (b.op) {
      case 'get': return ok(await getDocs(c, (b.paths || []).map(String)));
      case 'query': return ok(await runQuery(c, b.q || {}));
      case 'aggregate': return ok(JSON.stringify({ data: await runAggregate(c, b.q || {}, b.spec || {}) }));
      case 'commit': {
        const r = await commit(c, { writes: b.writes || [], reads: b.reads || [], id: b.id || null }, { authorize: makeAuthorizer(emp), actor: emp });
        if (r.events?.length) {
          const p = handleEvents(c, r.events, env).catch((e) => console.error('[events]', e));
          if (ctx.waitUntil) ctx.waitUntil(p); else await Promise.race([p, new Promise((res) => setTimeout(res, 2500))]);
        }
        (b.writes || []).forEach((w) => { if (w.path?.startsWith('employees/')) forgetEmployee(w.path.split('/')[1]); });
        return ok(JSON.stringify({ ok: true, seq: r.seq, duplicate: r.duplicate || undefined }));
      }
      case 'search': { // 🔎 بحث مباشر بالاسم/السيريال/التليفون (من غير فهارس)
        const rows = await search(c, b.s || {});
        return ok(`{"docs":[${rows.map((r) => `{"p":${JSON.stringify(r.path)},"v":${r.ver},"d":${r.data}}`).join(',')}]}`);
      }
      case 'changes': return ok(JSON.stringify(await changes(c, Number.isFinite(Number(b.since)) ? Number(b.since) : -1)));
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
