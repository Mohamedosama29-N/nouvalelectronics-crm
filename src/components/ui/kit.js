// 🎨 مكونات الشكل الموحّد: كل الشاشات تستخدم نفس الأزرار والكروت والشارات.
// القاعدة: زرار أساسي واحد (teal) لكل شاشة، الباقي محايد، والأحمر للحذف بس.
const base = 'inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50 disabled:cursor-not-allowed';
export const btn = {
  primary: `${base} px-4 py-2 bg-teal-600 text-white hover:bg-teal-700 shadow-sm`,
  secondary: `${base} px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700`,
  ghost: `${base} px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700`,
  danger: `${base} px-3.5 py-2 bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-900/30`,
  dangerSolid: `${base} px-4 py-2 bg-rose-600 text-white hover:bg-rose-700`,
};
export const card = 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700';
export const badge = {
  neutral: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  accent: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300',
  warn: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  danger: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
  ok: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
};
export const input = 'w-full border border-slate-200 dark:border-slate-700 p-2.5 rounded-lg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 bg-white dark:bg-slate-900 text-sm';
