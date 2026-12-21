// 📊 تقارير السيرفر: مقارنة الفروع وصافي الربح، الأصناف الراكدة، عمولات الفنيين،
// فحص الضمان بالسيريال، سجل تغيير الأسعار، وملخص اليوم على واتساب.
// كلها بتتحسب على السيرفر (Turso) فبتفتح بسرعة حتى مع آلاف الفواتير.
import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Boxes, Coins, History, Loader2, MessageCircle, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { callServerFn } from '../../utils/serverSession';
import { ymdLocal } from '../../utils/localDate';
import { exportToExcel } from '../../utils/exportUtils';
import { showError } from '../../utils/alerts';

const card = 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 p-4';
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50';
const inp = 'border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-sm bg-white dark:bg-slate-900';
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('ar-EG-u-nu-latn')} ج`;
const monthStart = () => { const d = new Date(); return ymdLocal(new Date(d.getFullYear(), d.getMonth(), 1)); };

/** @returns {[any, any]} */
function useServer(name, args, deps) {
  const [st, setSt] = useState(/** @type {Record<string, any>} */ ({ loading: true, data: null }));
  const run = () => { setSt((s) => ({ ...s, loading: true })); callServerFn(name, args).then((data) => setSt({ loading: false, data })).catch((e) => { showError(e.message); setSt({ loading: false, data: null }); }); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- بيتعاد لما الفلاتر تتغير
  useEffect(() => { const t = setTimeout(run, 0); return () => clearTimeout(t); }, deps);
  return [st, run];
}
/** @param {Record<string, any>} props */
const Range = ({ from, to, setFrom, setTo, onRefresh, loading }) => (
  <div className="flex flex-wrap items-center gap-2 text-xs">
    من <input type="date" className={inp} value={from} onChange={(e) => setFrom(e.target.value)} />
    لـ <input type="date" className={inp} value={to} onChange={(e) => setTo(e.target.value)} />
    <button type="button" onClick={onRefresh} className={`${btn} bg-slate-100 dark:bg-slate-700`}>{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>
  </div>
);

/** @param {Record<string, any>} props */
function BranchesTab({ warehouseMap }) {
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(ymdLocal());
  const [st, run] = useServer('branchReport', { from, to }, [from, to]);
  const rows = st.data?.rows || [];
  const tot = rows.reduce((a, r) => ({ revenue: a.revenue + r.revenue, tax: a.tax + (r.tax || 0), maintenance: a.maintenance + (r.maintenance || 0), cost: a.cost + r.cost, expenses: a.expenses + r.expenses, net: a.net + r.net }), { revenue: 0, tax: 0, maintenance: 0, cost: 0, expenses: 0, net: 0 });
  const name = (id) => warehouseMap?.[id] || (id === 'main' ? 'المخزن الرئيسي' : id);
  const maxRev = Math.max(1, ...rows.map((r) => r.revenue + (r.maintenance || 0)));
  return (
    <div className={`${card} space-y-3`}>
      <Range from={from} to={to} setFrom={setFrom} setTo={setTo} onRefresh={run} loading={st.loading} />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-slate-500 border-b border-slate-100 dark:border-slate-700">{['الفرع', 'الفواتير', 'المبيعات', 'ضريبة محصّلة', 'الصيانة', 'تكلفة البضاعة', 'مجمل الربح', 'المصروفات', 'صافي الربح', 'آجل', 'تذاكر'].map((h) => <th key={h} className="p-2 text-right">{h}</th>)}</tr></thead>
          <tbody>
            {rows.sort((a, b) => b.revenue - a.revenue).map((r) => (
              <tr key={r.warehouseId} className="border-b border-slate-50 dark:border-slate-700/50">
                <td className="p-2 font-bold">{name(r.warehouseId)}<div className="h-1.5 mt-1 rounded-full bg-teal-500" style={{ width: `${((r.revenue + (r.maintenance || 0)) / maxRev) * 100}%` }} /></td>
                <td className="p-2">{r.invoices}</td><td className="p-2 font-bold">{money(r.revenue)}</td><td className="p-2 text-slate-500">{money(r.tax || 0)}</td><td className="p-2">{money(r.maintenance || 0)}</td>
                <td className="p-2">{money(r.cost)}{r.missingCost > 0 && <span className="text-amber-600" title="أصناف من غير سعر تكلفة"> {r.missingCost}</span>}</td>
                <td className="p-2">{money(r.gross)}</td><td className="p-2 text-rose-600">{money(r.expenses)}</td>
                <td className={`p-2 font-black ${r.net >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{money(r.net)}</td>
                <td className="p-2 text-amber-600">{money(r.unpaid)}</td><td className="p-2">{r.tickets}</td>
              </tr>
            ))}
            {rows.length > 1 && <tr className="font-black"><td className="p-2">الإجمالي</td><td /><td className="p-2">{money(tot.revenue)}</td><td className="p-2">{money(tot.tax || 0)}</td><td className="p-2">{money(tot.maintenance)}</td><td className="p-2">{money(tot.cost)}</td><td className="p-2">{money(tot.revenue - (tot.tax || 0) + tot.maintenance - tot.cost)}</td><td className="p-2">{money(tot.expenses)}</td><td className="p-2">{money(tot.net)}</td><td /><td /></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">صافي الربح = (المبيعات + فلوس الصيانة) من غير الضريبة المحصّلة عليهم المقبوضة على التذاكر − تكلفة الأصناف المباعة (من سعر التكلفة المسجّل على الصنف) − مصروفات الفرع. = أصناف اتباعت من غير سعر تكلفة، فالربح الحقيقي أقل من المعروض.</p>
      {rows.length > 0 && <button type="button" onClick={() => exportToExcel(rows.map((r) => ({ 'الفرع': name(r.warehouseId), 'الفواتير': r.invoices, 'المبيعات': r.revenue, 'الضريبة': r.tax || 0, 'الصيانة': r.maintenance || 0, 'التكلفة': r.cost, 'مجمل الربح': r.gross, 'المصروفات': r.expenses, 'صافي الربح': r.net, 'آجل': r.unpaid, 'تذاكر': r.tickets })), `Branches_${from}_${to}`, 'الفروع')} className={`${btn} bg-slate-100 dark:bg-slate-700 w-fit`}>Excel</button>}
    </div>
  );
}

/** @param {Record<string, any>} props */
function DeadStockTab({ warehouseMap }) {
  const [days, setDays] = useState(90); const [wh, setWh] = useState('');
  const [st, run] = useServer('deadStock', { days, warehouseId: wh }, [days, wh]);
  const rows = st.data?.rows || [];
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        مااتباعش من <select className={inp} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} يوم</option>)}</select>
        <select className={inp} value={wh} onChange={(e) => setWh(e.target.value)}><option value="">كل المخازن</option>{Object.entries(warehouseMap || {}).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <button type="button" onClick={run} className={`${btn} bg-slate-100 dark:bg-slate-700`}>{st.loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>
        <b className="mr-auto">{rows.length} صنف · فلوس متجمدة {money(total)}</b>
      </div>
      <div className="overflow-x-auto max-h-[60vh]">
        <table className="w-full text-xs"><thead className="sticky top-0 bg-white dark:bg-slate-800"><tr className="text-slate-500">{['الصنف', 'السيريال', 'المخزن', 'الرصيد', 'القيمة', 'آخر بيع'].map((h) => <th key={h} className="p-2 text-right">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-slate-50 dark:border-slate-700/50"><td className="p-2 font-bold">{r.name}</td><td className="p-2" dir="ltr">{r.serial}</td><td className="p-2">{warehouseMap?.[r.warehouseId] || r.warehouseId}</td><td className="p-2">{r.qty}</td><td className="p-2">{money(r.value)}</td><td className="p-2">{r.lastSale || 'مااتباعش خالص'}</td></tr>)}</tbody>
        </table>
      </div>
      {rows.length > 0 && <button type="button" onClick={() => exportToExcel(rows.map((r) => ({ 'الصنف': r.name, 'السيريال': r.serial, 'المخزن': warehouseMap?.[r.warehouseId] || r.warehouseId, 'الرصيد': r.qty, 'القيمة': r.value, 'آخر بيع': r.lastSale || '' })), `DeadStock_${days}d`, 'الراكد')} className={`${btn} bg-slate-100 dark:bg-slate-700 w-fit`}>Excel</button>}
    </div>
  );
}

/** @param {Record<string, any>} props */
function CommissionsTab({ systemSettings }) {
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(ymdLocal());
  const [rate, setRate] = useState(() => Number(localStorage.getItem('erp_comm_rate')) || Number(systemSettings?.commissionRate) || 5);
  const [fixed, setFixed] = useState(() => Number(localStorage.getItem('erp_comm_fixed')) || 0);
  const [st, run] = useServer('commissions', { from, to }, [from, to]);
  useEffect(() => { try { localStorage.setItem('erp_comm_rate', String(rate)); localStorage.setItem('erp_comm_fixed', String(fixed)); } catch { /* */ } }, [rate, fixed]);
  const rows = (st.data?.rows || []).map((r) => ({ ...r, commission: (r.total * rate) / 100 + r.tickets * fixed }));
  return (
    <div className={`${card} space-y-3`}>
      <Range from={from} to={to} setFrom={setFrom} setTo={setTo} onRefresh={run} loading={st.loading} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        نسبة من قيمة التذكرة <input type="number" min="0" className={`${inp} w-20`} value={rate} onChange={(e) => setRate(Number(e.target.value) || 0)} /> %
        + مبلغ ثابت لكل تذكرة <input type="number" min="0" className={`${inp} w-24`} value={fixed} onChange={(e) => setFixed(Number(e.target.value) || 0)} /> ج
      </div>
      <table className="w-full text-xs"><thead><tr className="text-slate-500">{['الفني', 'تذاكر اتسلمت', 'قيمتها', 'المحصّل', 'العمولة'].map((h) => <th key={h} className="p-2 text-right">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.tech} className="border-t border-slate-50 dark:border-slate-700/50"><td className="p-2 font-bold">{r.tech}</td><td className="p-2">{r.tickets}</td><td className="p-2">{money(r.total)}</td><td className="p-2">{money(r.paid)}</td><td className="p-2 font-black text-emerald-600">{money(r.commission)}</td></tr>)}</tbody>
      </table>
      <p className="text-[11px] text-slate-500">بيتحسب على التذاكر اللي اتسلمت للعميل في الفترة، والفني هو المعيّن على التذكرة.</p>
      {rows.length > 0 && <button type="button" onClick={() => exportToExcel(rows.map((r) => ({ 'الفني': r.tech, 'التذاكر': r.tickets, 'القيمة': r.total, 'المحصل': r.paid, 'العمولة': Math.round(r.commission) })), `Commissions_${from}_${to}`, 'العمولات')} className={`${btn} bg-slate-100 dark:bg-slate-700 w-fit`}>Excel (للمرتبات)</button>}
    </div>
  );
}

/** @param {Record<string, any>} props */
function WarrantyTab({ warehouseMap }) {
  const [serial, setSerial] = useState(''); const [st, setSt] = useState(null); const [busy, setBusy] = useState(false);
  const go = async (e) => { e?.preventDefault(); setBusy(true); try { setSt((await callServerFn('warrantyLookup', { serial })).rows); } catch (er) { showError(er.message); } setBusy(false); };
  return (
    <div className={`${card} space-y-3`}>
      <form onSubmit={go} className="flex gap-2"><input className={`${inp} flex-1`} dir="ltr" placeholder="سيريال الجهاز" value={serial} onChange={(e) => setSerial(e.target.value)} /><button type="submit" disabled={busy || serial.trim().length < 3} className={`${btn} bg-teal-600 text-white`}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} فحص</button></form>
      {st && (st.length === 0 ? <p className="text-xs text-slate-500">السيريال ده مااتباعش من عندنا (أو اتباع قبل ما السيستم يسجّل السيريالات).</p> : st.map((r) => (
        <div key={`${r.id}-${r.serial}`} className={`rounded-xl p-3 text-xs space-y-1 border ${r.inWarranty ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20' : 'border-rose-200 bg-rose-50 dark:bg-rose-900/20'}`}>
          <p className="font-black text-sm">{r.inWarranty ? 'في الضمان' : 'خارج الضمان'} {r.warrantyEnd ? `(لحد ${r.warrantyEnd})` : '(مفيش ضمان مسجّل)'}</p>
          <p>{r.item} · فاتورة {r.invoiceNumber} بتاريخ {r.at}</p>
          <p>العميل: {r.customer} {r.phone ? `(${r.phone})` : ''} · الفرع: {warehouseMap?.[r.warehouseId] || r.warehouseId} · البايع: {r.seller}</p>
        </div>
      )))}
    </div>
  );
}

function PriceLogTab() {
  const [days, setDays] = useState(30);
  const [st, run] = useServer('priceLog', { days }, [days]);
  const rows = st.data?.rows || [];
  return (
    <div className={`${card} space-y-3`}>
      <div className="flex items-center gap-2 text-xs">آخر <select className={inp} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} يوم</option>)}</select><button type="button" onClick={run} className={`${btn} bg-slate-100 dark:bg-slate-700`}>{st.loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button></div>
      {rows.length === 0 ? <p className="text-xs text-slate-400">مفيش تغييرات أسعار في الفترة دي.</p> : (
        <table className="w-full text-xs"><thead><tr className="text-slate-500">{['الوقت', 'الصنف', 'الحقل', 'قبل', 'بعد', 'مين'].map((h) => <th key={h} className="p-2 text-right">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-50 dark:border-slate-700/50"><td className="p-2">{r.at}</td><td className="p-2">{r.label}</td><td className="p-2">{r.field === 'price' ? 'سعر البيع' : 'التكلفة'}</td><td className="p-2 text-rose-600">{r.before}</td><td className="p-2 text-emerald-700">{r.after}</td><td className="p-2">{r.by}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/** @param {Record<string, any>} props */
function DailyTab({ systemSettings }) {
  const [day, setDay] = useState(ymdLocal());
  const [phone, setPhone] = useState(() => localStorage.getItem('erp_daily_wa') || systemSettings?.ownerPhone || '');
  const [st, run] = useServer('dailyStats', { day }, [day]);
  const d = st.data;
  const text = useMemo(() => (d ? [`ملخص يوم ${d.day} — ${systemSettings?.companyName || ''}`, `الفواتير: ${d.invoices}`, `المبيعات: ${money(d.sales)}`, `الصيانة: ${money(d.maintenance || 0)}`, `المصروفات: ${money(d.expenses)}`, `تذاكر جديدة: ${d.newTickets}`, `أجهزة اتسلمت: ${d.delivered}`, `أصناف تحت حد الطلب: ${d.lowStock}`].join('\n') : ''), [d, systemSettings]);
  const wa = () => {
    try { localStorage.setItem('erp_daily_wa', phone); } catch { /* */ }
    let p = phone.replace(/\D/g, ''); if (p.startsWith('0')) p = `2${p}`;
    window.open(`https://wa.me/${p}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  return (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">اليوم <input type="date" className={inp} value={day} onChange={(e) => setDay(e.target.value)} /><button type="button" onClick={run} className={`${btn} bg-slate-100 dark:bg-slate-700`}>{st.loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button></div>
      {d && <pre className="text-sm whitespace-pre-wrap bg-slate-50 dark:bg-slate-900 rounded-xl p-3 font-sans">{text}</pre>}
      <div className="flex flex-wrap gap-2"><input className={`${inp} flex-1`} dir="ltr" placeholder="رقم واتساب (المدير)" value={phone} onChange={(e) => setPhone(e.target.value)} /><button type="button" disabled={!d || !phone} onClick={wa} className={`${btn} bg-emerald-600 text-white`}><MessageCircle size={14} /> ابعت على واتساب</button></div>
    </div>
  );
}

/** @type {any[][]} */
const TABS = [
  ['branches', 'الفروع وصافي الربح', BarChart3, BranchesTab],
  ['dead', 'الأصناف الراكدة', Boxes, DeadStockTab],
  ['comm', 'عمولات الفنيين', Coins, CommissionsTab],
  ['warranty', 'فحص الضمان بالسيريال', ShieldCheck, WarrantyTab],
  ['prices', 'سجل تغيير الأسعار', History, PriceLogTab],
  ['daily', 'ملخص اليوم على واتساب', MessageCircle, DailyTab],
];

/** @param {Record<string, any>} props */
export function ExtrasHub({ appUser, systemSettings, warehouseMap }) {
  const [tab, setTab] = useState(appUser?.role === 'admin' || appUser?.permissions?.viewReports ? 'branches' : 'warranty');
  const T = TABS.find((t) => t[0] === tab)[3];
  return (
    <section className="space-y-4" dir="rtl">
      <div className={`${card} flex flex-wrap gap-1.5`}>
        {TABS.map((t) => { const [id, label] = t; const TabIcon = t[2]; return <button key={id} type="button" onClick={() => setTab(id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold ${tab === id ? 'bg-teal-600 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}><TabIcon size={14} /> {label}</button>; })}
      </div>
      <T appUser={appUser} systemSettings={systemSettings} warehouseMap={warehouseMap} />
    </section>
  );
}
export default ExtrasHub;
