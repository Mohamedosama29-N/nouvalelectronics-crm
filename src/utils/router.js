// @ts-check
// 🔗 روابط للصفحات: #/tickets و #/tickets/<id>
// كل صفحة ليها لينك، زرار «رجوع» في المتصفح بيرجع للصفحة اللي قبلها، والتحديث (F5) بيفضل في نفس الصفحة،
// وتقدر تبعت لزميلك لينك تذكرة بعينها.
const VIEW_RE = /^[a-z_]+$/;

export function parseHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => decodeURIComponent(x));
  const view = VIEW_RE.test(parts[0] || '') ? parts[0] : null;
  const id = view && parts[1] && /^[\w-]{1,80}$/.test(parts[1]) ? parts[1] : null;
  return { view, id };
}

export const hashFor = (view, id = null) => `#/${view}${id ? `/${encodeURIComponent(id)}` : ''}`;

/** يغيّر اللينك من غير ما يعيد تحميل الصفحة. replace = من غير ما يزوّد خطوة في «رجوع» */
export function setHash(view, id = null, { replace = false } = {}) {
  if (typeof window === 'undefined' || !view) return;
  const next = hashFor(view, id);
  if (window.location.hash === next) return;
  const url = `${window.location.pathname}${window.location.search}${next}`;
  if (replace) window.history.replaceState(window.history.state, '', url);
  else window.history.pushState(window.history.state, '', url);
}

/** لينك كامل لصفحة/سجل (للنسخ والمشاركة) */
export const linkTo = (view, id = null) => `${window.location.origin}${window.location.pathname}${hashFor(view, id)}`;
