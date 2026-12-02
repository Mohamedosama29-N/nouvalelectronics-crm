// 🚪 معالج طلبات الداتا بيز (بيستخدمه api/db.js على Vercel، وvite.config.js وقت التشغيل المحلي).
// المتغيرات (على السيرفر بس — من غير VITE_ عشان ماتوصلش للمتصفح أبداً):
//   TURSO_DATABASE_URL   libsql://xxxx.turso.io   (أو file:local.db للتجربة على جهازك)
//   TURSO_AUTH_TOKEN     توكن الداتا بيز من Turso
//   FIREBASE_PROJECT_ID  (اختياري — لو مش موجود بياخد VITE_FIREBASE_PROJECT_ID)
import { changes, commit, DbError, ensureSchema, getDocs, runAggregate, runQuery } from './dbCore.js';
import { createTursoClient } from './turso.js';
import { verifyFirebaseToken } from './firebaseAuth.js';

let conn = null;
async function connection(env) {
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

/** body (object) + header Authorization → { status, body (string) } */
export async function handleDbRequest(body, authHeader, env = process.env) {
  try {
    if (env.TURSO_API_AUTH !== 'off') {
      const projectId = env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID;
      if (!projectId) throw new DbError('failed-precondition', 'FIREBASE_PROJECT_ID مش مضبوط على السيرفر');
      const token = /^Bearer\s+(.+)$/i.exec(authHeader || '')?.[1];
      const user = token ? await verifyFirebaseToken(token, projectId) : null;
      if (!user) throw new DbError('unauthenticated', 'لازم تسجيل دخول صالح');
    }
    const c = await connection(env);
    await ensureSchema(c);
    const b = body || {};
    switch (b.op) {
      case 'get': return ok(await getDocs(c, (b.paths || []).map(String)));
      case 'query': return ok(await runQuery(c, b.q || {}));
      case 'aggregate': return ok(JSON.stringify({ data: await runAggregate(c, b.q || {}, b.spec || {}) }));
      case 'commit': return ok(JSON.stringify(await commit(c, { writes: b.writes || [], reads: b.reads || [], id: b.id || null })));
      case 'changes': return ok(JSON.stringify(await changes(c, Number.isFinite(Number(b.since)) ? Number(b.since) : -1)));
      case 'ping': return ok('{"ok":true}');
      default: throw new DbError('invalid-argument', `عملية غير معروفة: ${b.op}`);
    }
  } catch (e) {
    const code = e?.code && STATUS[e.code] ? e.code : 'internal';
    if (code === 'internal') console.error('[db]', e);
    return { status: STATUS[code] || 500, body: JSON.stringify({ error: { code, message: String(e?.message || e) } }) };
  }
}
const ok = (body) => ({ status: 200, body });
