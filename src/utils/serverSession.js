// 🔐 جلسة الدخول بتاعة السيرفر (لما السيستم على Turso). التذكرة بتتحفظ على الجهاز،
// وكل طلب للداتا بيز بيتبعت معاها. لو انتهت أو اتقفلت، السيستم بيرجّع لشاشة الدخول.
const KEY = 'erp_session_v1';
export const DB_IS_TURSO = import.meta.env?.VITE_DB_BACKEND === 'turso';

export function getSession() {
  try {
    const t = localStorage.getItem(KEY);
    if (!t) return null;
    const p = JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    if (!p.exp || p.exp * 1000 < Date.now()) { localStorage.removeItem(KEY); return null; }
    return t;
  } catch { return null; }
}
export const setSession = (t) => { try { if (t) localStorage.setItem(KEY, t); } catch { /* */ } };
export const clearSession = () => { try { localStorage.removeItem(KEY); } catch { /* */ } };

let expiredFired = false;
export function sessionExpired() {
  clearSession();
  if (expiredFired) return;
  expiredFired = true;
  setTimeout(() => { expiredFired = false; }, 5000);
  try { window.dispatchEvent(new CustomEvent('erp:session-expired')); } catch { /* */ }
}

/** وظايف السيرفر: POST /api/fn — الأخطاء بنفس شكل Firebase Functions (functions/<code>) */
export async function callServerFn(name, data = {}) {
  const t = getSession();
  let res;
  try {
    res = await fetch(import.meta.env?.VITE_TURSO_FN_URL || '/api/fn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify({ name, data }),
    });
  } catch (e) { throw Object.assign(new Error(`مفيش اتصال بالسيرفر: ${e?.message || e}`), { code: 'functions/unavailable' }); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) {
    const code = out.error?.code || 'internal';
    if (code === 'unauthenticated' && t && name !== 'customLogin') sessionExpired();
    throw Object.assign(new Error(out.error?.message || `HTTP ${res.status}`), { code: `functions/${code}` });
  }
  return out.data;
}
