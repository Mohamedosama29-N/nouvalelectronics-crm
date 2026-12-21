// @ts-check
// ↩️ «اتمسح — تراجع»: بدل «متأكد؟» قبل كل حذف بسيط، الحاجة بتتنفذ على طول وبيظهر شريط فيه
// زرار «تراجع» لمدة كام ثانية. أسرع للمستخدم، والغلطة ليها رجوع.
let current = null;

export function showUndo(message, onUndo, { ms = 7000 } = {}) {
  if (typeof document === 'undefined') return;
  if (current) current.close();
  const box = document.createElement('div');
  box.setAttribute('role', 'status');
  box.dir = 'rtl';
  box.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-4 bg-slate-900 text-white text-sm font-bold rounded-xl shadow-2xl px-4 py-3';
  const text = document.createElement('span'); text.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = 'تراجع';
  btn.className = 'text-teal-300 hover:text-teal-200 underline underline-offset-4';
  box.append(text, btn);
  document.body.appendChild(box);
  let done = false;
  const close = () => { if (done) return; done = true; clearTimeout(timer); box.remove(); if (current?.box === box) current = null; };
  const timer = setTimeout(close, ms);
  btn.onclick = async () => {
    close();
    try { await onUndo(); } catch (e) { console.error('undo failed', e); }
  };
  current = { box, close };
}
