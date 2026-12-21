import React, { useEffect, useState } from 'react';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { db } from '../../firebase/config';
import { hashPassword, verifyPassword } from '../../utils/security';
import { authErrorMessage, changeMyPassword } from '../../utils/secureAuth';
import { isRealSession } from '../../utils/authSession';
import { DB_IS_TURSO, callServerFn, setSession } from '../../utils/serverSession';
import { showError, showSuccess } from '../../utils/alerts';
import { logUserActivity } from '../../utils/activityLog';

const inp = 'w-full border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500';
const btn = 'w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold disabled:opacity-50';

// 🔐 التحقق بخطوتين (Google Authenticator) — على Turso بس (السيرفر هو اللي بيتحقق من الكود)
/** @param {Record<string, any>} props */
function TwoFactorSection({ appUser }) {
  const [st, setSt] = useState({ loading: true, enabled: false });
  const [setup, setSetup] = useState(null); // { secret, uri, qr }
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    callServerFn('totpStatus').then((r) => setSt({ loading: false, enabled: r.enabled })).catch(() => setSt({ loading: false, enabled: false }));
  }, []);

  const start = async () => {
    setBusy(true);
    try {
      const r = await callServerFn('totpSetup');
      const QR = (await import('qrcode')).default;
      setSetup({ ...r, qr: await QR.toDataURL(r.uri, { margin: 1, width: 200 }) });
    } catch (e) { showError(e.message); }
    setBusy(false);
  };
  const enable = async () => {
    setBusy(true);
    try {
      await callServerFn('totpEnable', { code });
      setSt({ loading: false, enabled: true }); setSetup(null); setCode('');
      await logUserActivity(appUser, 'تفعيل التحقق بخطوتين', 'فعّل التحقق بخطوتين');
      showSuccess('التحقق بخطوتين اتفعّل. من المرة الجاية هيطلب منك الكود بعد الباسورد.');
    } catch (e) { showError(e.message); }
    setBusy(false);
  };
  const disable = async () => {
    setBusy(true);
    try {
      await callServerFn('totpDisable', { password: pw, code });
      setSt({ loading: false, enabled: false }); setPw(''); setCode('');
      showSuccess('التحقق بخطوتين اتقفل');
    } catch (e) { showError(e.message); }
    setBusy(false);
  };
  const revokeOthers = async () => {
    setBusy(true);
    try { const r = await callServerFn('revokeMySessions'); setSession(r.session); showSuccess('اتقفلت كل الجلسات على الأجهزة التانية'); } catch (e) { showError(e.message); }
    setBusy(false);
  };

  if (st.loading) return <p className="text-xs text-slate-400">...</p>;
  return (
    <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
      <h4 className="font-black text-sm flex items-center gap-2 text-slate-800 dark:text-white"><ShieldCheck size={16} className="text-teal-600" /> التحقق بخطوتين {st.enabled ? <span className="text-xs text-emerald-600">(مفعّل)</span> : <span className="text-xs text-slate-400">(مقفول)</span>}</h4>
      {!st.enabled && !setup && (
        <>
          <p className="text-xs text-slate-500">بعد الباسورد هيطلب كود من تطبيق Google Authenticator على موبايلك. لو حد عرف الباسورد مش هيقدر يدخل. (مهم جداً لحساب الأدمن)</p>
          <button type="button" onClick={start} disabled={busy} className={`${btn} bg-slate-800 text-white`}>{busy && <Loader2 size={16} className="animate-spin" />} تفعيل</button>
        </>
      )}
      {setup && (
        <>
          <p className="text-xs text-slate-500">1) نزّل تطبيق <b>Google Authenticator</b> على موبايلك. 2) دوس + وامسح الكود ده. 3) اكتب الـ 6 أرقام اللي ظهروا.</p>
          <img src={setup.qr} alt="QR" className="mx-auto rounded-lg bg-white p-1" width={180} height={180} />
          <p className="text-[11px] text-center text-slate-400 break-all" dir="ltr">{setup.secret}</p>
          <input className={inp} dir="ltr" inputMode="numeric" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="button" onClick={enable} disabled={busy || code.length < 6} className={`${btn} bg-teal-600 text-white`}>{busy && <Loader2 size={16} className="animate-spin" />} تأكيد وتفعيل</button>
        </>
      )}
      {st.enabled && (
        <>
          <input type="password" className={inp} placeholder="الباسورد (لقفل التحقق بخطوتين)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className={inp} dir="ltr" inputMode="numeric" maxLength={6} placeholder="كود التطبيق" value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="button" onClick={disable} disabled={busy || !pw || code.length < 6} className={`${btn} bg-rose-50 text-rose-700`}>قفل التحقق بخطوتين</button>
        </>
      )}
      <button type="button" onClick={revokeOthers} disabled={busy} className={`${btn} bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs`}>اقفل الدخول على كل الأجهزة التانية</button>
    </div>
  );
}

// 🔑 الموظف يغيّر باسوورده بنفسه — بيتغير في السيستم وفي الدخول الآمن (لو متفعّل) مع بعض
/** @param {Record<string, any>} props */
export function ChangeMyPassword({ appUser, onClose }) {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (f.next.length < 6) return showError('الباسورد الجديد لازم يكون 6 حروف على الأقل');
    if (f.next !== f.confirm) return showError('تأكيد الباسورد مش مطابق');
    if (f.next === f.current) return showError('الباسورد الجديد زي القديم');
    setBusy(true);
    try {
      if (DB_IS_TURSO) {
        // السيرفر بيتأكد من الباسورد القديم (المتصفح مابيشوفش الباسوردات خالص)
        await callServerFn('changeMyPassword', { current: f.current, next: f.next });
      } else {
        const ref = doc(db, 'employees', appUser.id);
        const snap = await getDoc(ref);
        const stored = snap.data()?.pass;
        const secure = isRealSession();
        if (!secure && !verifyPassword(f.current, stored).valid) { showError('الباسورد الحالي غلط'); setBusy(false); return; }
        if (secure) await changeMyPassword(f.current, f.next);
        await updateDoc(ref, { pass: hashPassword(f.next) });
      }
      await logUserActivity(appUser, 'تغيير كلمة السر', 'غيّر كلمة السر بنفسه');
      showSuccess('اتغيّر الباسورد');
      onClose();
    } catch (err) {
      console.error(err);
      if (DB_IS_TURSO) showError(err.message);
      else showError(err?.code === 'auth/requires-recent-login' ? 'سجّل خروج ودخول تاني وجرّب' : authErrorMessage(err));
    }
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-4" dir="rtl" role="dialog" aria-modal="true" aria-label="تغيير كلمة السر">
      <div className="anim-pop bg-white dark:bg-slate-800 rounded-2xl p-6 w-full max-w-sm space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={save} className="space-y-3">
          <div className="flex items-center justify-between"><h3 className="font-black flex items-center gap-2 text-slate-800 dark:text-white"><KeyRound size={18} className="text-teal-600" /> تغيير كلمة السر</h3><button type="button" aria-label="إغلاق" onClick={onClose}><X size={18} /></button></div>
          <input type="password" autoComplete="current-password" className={inp} placeholder="الباسورد الحالي" aria-label="الباسورد الحالي" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
          <input type="password" autoComplete="new-password" className={inp} placeholder="الباسورد الجديد (6 حروف أو أكتر)" aria-label="الباسورد الجديد" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
          <input type="password" autoComplete="new-password" className={inp} placeholder="تأكيد الباسورد الجديد" aria-label="تأكيد الباسورد" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          <button type="submit" disabled={busy} className={`${btn} bg-teal-600 text-white`}>{busy && <Loader2 size={16} className="animate-spin" />} حفظ</button>
        </form>
        {DB_IS_TURSO && <TwoFactorSection appUser={appUser} />}
      </div>
    </div>
  );
}
