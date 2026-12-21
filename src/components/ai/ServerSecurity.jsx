// 🛡️ شاشات الأمان لما السيستم على Turso: النسخ الاحتياطية التلقائية اليومية + الدخول والتحقق بخطوتين
import React, { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { CloudDownload, KeyRound, Loader2, RefreshCw, RotateCcw, ShieldCheck, ShieldOff } from 'lucide-react';
import { db } from '../../firebase/config';
import { callServerFn } from '../../utils/serverSession';
import { showConfirm, showError, showSuccess } from '../../utils/alerts';

const card = 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 p-4';
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50';
const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });

export function ServerBackupsCard() {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null); // { day, collections }
  const [busy, setBusy] = useState('');
  const load = () => callServerFn('listSnapshots').then((r) => setList(r.snapshots)).catch((e) => { setList([]); showError(e.message); });
  useEffect(() => { load(); }, []);

  const backupNow = async () => {
    setBusy('now');
    try { const r = await callServerFn('backupNow'); showSuccess(`اتعملت نسخة فيها ${r.docs.toLocaleString('ar-EG-u-nu-latn')} مستند`); load(); } catch (e) { showError(e.message); }
    setBusy('');
  };
  const openDay = async (day) => {
    setBusy(day);
    try { const r = await callServerFn('snapshotCollections', { day }); setOpen({ day, collections: r.collections, chosen: [] }); } catch (e) { showError(e.message); }
    setBusy('');
  };
  const download = async () => {
    setBusy('dl');
    try {
      const data = {}; const counts = {};
      for (const c of open.collections) {
        if (c.coll.includes('/')) continue; // subcollections مش في صيغة الملف
        const r = await callServerFn('snapshotFile', { day: open.day, coll: c.coll });
        data[c.coll] = r.docs; counts[c.coll] = r.docs.length;
      }
      const blob = new Blob([JSON.stringify({ app: 'nouval-erp', version: 2, createdAt: new Date(`${open.day}T03:00:00`).toISOString(), createdBy: 'نسخة تلقائية', counts, errors: [], data })], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `nouval-auto-backup-${open.day}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      showSuccess('النسخة اتنزلت على جهازك');
    } catch (e) { showError(e.message); }
    setBusy('');
  };
  const restore = async (mode) => {
    if (!open.chosen.length) return showError('اختار الجداول اللي عايز ترجّعها');
    const msg = mode === 'missing'
      ? `هيرجّع المستندات اللي اتمسحت بس من: ${open.chosen.join('، ')}. أي حاجة موجودة دلوقتي مش هتتلمس.`
      : `هيرجّع ${open.chosen.join('، ')} زي ما كانوا يوم ${open.day} بالظبط. أي تعديل اتعمل بعد اليوم ده على نفس المستندات هيضيع.`;
    if (!(await showConfirm('استرجاع من نسخة تلقائية', msg, 'warning', 'أيوه، استرجع'))) return;
    setBusy('restore');
    try {
      const r = await callServerFn('restoreSnapshot', { day: open.day, collections: open.chosen, mode });
      showSuccess(`اترجع: ${Object.entries(r.restored).map(([k, v]) => `${k} (${v})`).join('، ')}`);
    } catch (e) { showError(e.message); }
    setBusy('');
  };

  return (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-black text-sm flex items-center gap-2"><CloudDownload size={16} className="text-teal-600" /> النسخ التلقائية على السيرفر</p>
        <button type="button" onClick={backupNow} disabled={!!busy} className={`${btn} bg-teal-600 text-white mr-auto`}>{busy === 'now' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} اعمل نسخة دلوقتي</button>
      </div>
      <p className="text-[11px] text-slate-500">كل يوم الساعة 3 الفجر بتتعمل نسخة كاملة لوحدها، وبنحتفظ بآخر 14 يوم. تقدر تنزّلها كملف، أو ترجّع منها جداول معينة.</p>
      {!list ? <Loader2 className="animate-spin text-teal-600" /> : !list.length ? <p className="text-xs text-slate-400">لسه مفيش نسخ. أول نسخة هتتعمل الليلة، أو دوس «اعمل نسخة دلوقتي».</p> : (
        <div className="space-y-1">
          {list.map((s) => (
            <div key={s.day} className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-700 pt-1 text-xs">
              <b>{fmtDay(s.day)}</b><span className="text-slate-500">{Number(s.docs).toLocaleString('ar-EG-u-nu-latn')} مستند · {(s.bytes / 1048576).toFixed(1)} ميجا</span>
              <button type="button" onClick={() => openDay(s.day)} disabled={!!busy} className={`${btn} bg-slate-100 dark:bg-slate-700 mr-auto`}>{busy === s.day ? <Loader2 size={12} className="animate-spin" /> : null} فتح</button>
            </div>
          ))}
        </div>
      )}
      {open && (
        <div className="border border-teal-200 dark:border-teal-800 rounded-xl p-3 space-y-2 text-xs">
          <p className="font-black">نسخة {fmtDay(open.day)}</p>
          <div className="flex flex-wrap gap-1.5">
            {open.collections.map((c) => {
              const on = open.chosen.includes(c.coll);
              return <button key={c.coll} type="button" onClick={() => setOpen({ ...open, chosen: on ? open.chosen.filter((x) => x !== c.coll) : [...open.chosen, c.coll] })} className={`${btn} ${on ? 'bg-teal-600 text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>{c.coll} ({Number(c.n).toLocaleString('ar-EG-u-nu-latn')})</button>;
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={download} disabled={!!busy} className={`${btn} bg-slate-800 text-white`}>{busy === 'dl' ? <Loader2 size={12} className="animate-spin" /> : <CloudDownload size={12} />} نزّل النسخة كلها كملف</button>
            <button type="button" onClick={() => restore('missing')} disabled={!!busy} className={`${btn} bg-emerald-600 text-white`}><RotateCcw size={12} /> رجّع المحذوف بس (آمن)</button>
            <button type="button" onClick={() => restore('overwrite')} disabled={!!busy} className={`${btn} bg-rose-600 text-white`}><RotateCcw size={12} /> رجّعهم زي ما كانوا بالظبط</button>
            <button type="button" onClick={() => setOpen(null)} className={`${btn} bg-slate-100 dark:bg-slate-700`}>قفل</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** @param {Record<string, any>} props */
export function TursoLoginTab({ appUser }) {
  const [emps, setEmps] = useState(null);
  const load = () => getDocs(collection(db, 'employees')).then((s) => setEmps(s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((e) => !e.isDisabled))).catch(() => setEmps([]));
  useEffect(() => { load(); }, []);
  const reset2fa = async (e) => {
    if (!(await showConfirm('إلغاء التحقق بخطوتين', `هيتلغي التحقق بخطوتين لـ ${e.name} (مثلاً ضيّع موبايله)، وهيخرج من كل الأجهزة.`, 'warning', 'أيوه'))) return;
    try { await callServerFn('totpReset', { employeeId: e.id }); showSuccess('اتلغى'); load(); } catch (err) { showError(err.message); }
  };
  const admins = (emps || []).filter((e) => e.role === 'admin');
  return (
    <div className="space-y-4">
      <div className={`${card} space-y-2 text-sm`}>
        <p className="font-black flex items-center gap-2"><KeyRound size={16} className="text-teal-600" /> الدخول على السيرفر (Turso)</p>
        <p className="text-xs text-slate-600 dark:text-slate-300">الدخول بقى بيتأكد منه السيرفر، والباسوردات مابتوصلش للمتصفح خالص. كل طلب للداتا بيز بيتأكد إن الموظف مسجّل ومش موقوف، وإن عنده صلاحية الحذف أو تعديل المستخدمين والإعدادات. الجلسة بتخلص بعد 24 ساعة.</p>
        {admins.some((e) => !e.totpEnabled) && <p className="text-xs font-bold text-amber-700 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-2">فيه حساب أدمن من غير تحقق بخطوتين. فعّله من «تغيير كلمة السر» تحت في القايمة.</p>}
      </div>
      <div className={`${card} space-y-1`}>
        <p className="font-black text-sm">التحقق بخطوتين للموظفين</p>
        {!emps ? <Loader2 className="animate-spin text-teal-600" /> : emps.map((e) => (
          <div key={e.id} className="flex items-center gap-2 border-t border-slate-100 dark:border-slate-700 pt-1 text-xs">
            {e.totpEnabled ? <ShieldCheck size={14} className="text-emerald-600" /> : <ShieldOff size={14} className="text-slate-400" />}
            <b>{e.name}</b><span className="text-slate-500" dir="ltr">{e.email}</span>
            {e.totpEnabled && appUser?.role === 'admin' && e.id !== appUser.id && <button type="button" onClick={() => reset2fa(e)} className={`${btn} bg-slate-100 dark:bg-slate-700 mr-auto`}>إلغاء (ضيّع موبايله)</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
