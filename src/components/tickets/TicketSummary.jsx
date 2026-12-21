// 🧭 «الملخص»: أول حاجة بتظهر لما تفتح التذكرة — كل اللي الكول سنتر أو الفني محتاجه في شاشة واحدة:
// الخطوة الجاية بزرار، تليفون العميل (اتصال/واتساب)، الجهاز والعطل، القطع (المركّبة والمطلوبة وحالتها)،
// الحساب، وآخر اللي حصل. التفاصيل الكاملة لسه في باقي التبويبات.
import React from 'react';
import { Phone, MessageCircle, Package, Wallet, History, ArrowLeft, Wrench } from 'lucide-react';
import { nextStepOf } from '../../utils/ticketNextStep';
import { ticketDue, ticketRemaining } from '../../utils/ticketTotals';
import { formatDate } from '../../utils/format';
import { TicketRequestedParts } from './TicketRequestedParts';
import { TICKET_STATUSES } from '../../constants/tickets';

const fmt = (n) => (Number(n) || 0).toLocaleString('en-US');
const waNumber = (phone) => {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = `2${p}`;
  if (p.length === 10 && p.startsWith('1')) p = `20${p}`;
  return p;
};
const Box = ({ icon, title, action = null, children }) => (
  <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
    <div className="flex items-center gap-2 mb-3">
      {React.createElement(icon, { size: 16, className: 'text-teal-600 dark:text-teal-400' })}
      <h4 className="font-black text-sm text-slate-800 dark:text-slate-100">{title}</h4>
      <div className="ms-auto">{action}</div>
    </div>
    {children}
  </section>
);

/** @param {{ ticket: any, ctx: Record<string, any> }} props */
export function TicketSummary({ ticket, ctx }) {
  const { handleUpdateStatus, setTicketTab, warehouseMap, appUser } = ctx;
  const step = nextStepOf(ticket);
  const canStatus = appUser?.role === 'admin' || appUser?.permissions?.changeTicketStatus;
  const statusLabel = TICKET_STATUSES.find((s) => s.value === ticket.status)?.label || ticket.status || '-';
  const parts = ticket.spareParts || [];
  const history = [...(ticket.history || [])].slice(-3).reverse();
  const phone = ticket.customerPhone || '';
  const goMoney = <button type="button" onClick={() => setTicketTab('money')} className="text-xs font-bold text-teal-600 hover:underline inline-flex items-center gap-1">إدارة القطع والحساب <ArrowLeft size={12} /></button>;

  return (
    <div className="space-y-4" data-testid="ticket-summary">
      {/* 👣 الخطوة الجاية */}
      <section className={`rounded-2xl p-4 border ${step.done ? 'bg-slate-50 border-slate-200 dark:bg-slate-900/40 dark:border-slate-700' : 'bg-teal-50 border-teal-200 dark:bg-teal-900/20 dark:border-teal-800'}`}>
        <p className="text-xs text-slate-500 dark:text-slate-400">الحالة دلوقتي: <b className="text-slate-800 dark:text-slate-100">{statusLabel}</b></p>
        <p className="font-black text-teal-800 dark:text-teal-200 mt-1">{step.hint || 'اختار الحالة الجاية من فوق'}</p>
        {canStatus && step.next.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {step.next.map((n, i) => (
              <button key={n.status} type="button" onClick={() => handleUpdateStatus(ticket.id, n.status)}
                className={`px-4 py-2 rounded-xl text-sm font-bold ${i === 0 ? 'bg-teal-600 text-white hover:bg-teal-700' : 'bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-50'}`}>
                {n.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 📞 العميل */}
        <Box icon={Phone} title="العميل">
          <p className="font-black text-slate-800 dark:text-slate-100">{ticket.customerName || '-'}</p>
          {phone && (
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="font-mono font-bold" dir="ltr">{phone}</span>
              <a href={`tel:${phone}`} className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"><Phone size={12} /> اتصال</a>
              <a href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noopener noreferrer" className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1"><MessageCircle size={12} /> واتساب</a>
            </div>
          )}
          {(ticket.governorate || ticket.city || ticket.address) && <p className="text-xs text-slate-500 mt-2">{[ticket.governorate, ticket.city, ticket.address].filter(Boolean).join(' · ')}</p>}
        </Box>

        {/* 🔧 الجهاز والعطل */}
        <Box icon={Wrench} title="الجهاز والعطل">
          <p className="font-bold text-slate-800 dark:text-slate-100">{[ticket.device, ticket.deviceModel].filter(Boolean).join(' · ') || '-'}</p>
          {ticket.deviceSerial && <p className="text-[11px] font-mono text-slate-400 mt-0.5" dir="ltr">{ticket.deviceSerial}</p>}
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 whitespace-pre-wrap line-clamp-4">{ticket.issue || ticket.mainFaultDescription || '-'}</p>
        </Box>
      </div>

      {/* 📦 القطع: المركّبة + المطلوبة (من أول ما تتطلب، قبل موافقة المخزن) */}
      <Box icon={Package} title="قطع الغيار" action={goMoney}>
        {parts.length > 0 ? (
          <ul className="space-y-1 mb-3">
            {parts.map((p, i) => (
              <li key={p.id || i} className="flex items-center gap-2 text-sm">
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800">اتركّبت</span>
                <span className="font-bold">{p.name}</span>
                <span className="text-xs text-slate-500">× {p.quantity || 1}</span>
                <span className="ms-auto text-xs text-slate-500">{fmt((Number(p.price) || 0) * (Number(p.quantity) || 1))} ج</span>
              </li>
            ))}
          </ul>
        ) : null}
        <TicketRequestedParts ticket={ticket} warehouseMap={warehouseMap} compact />
        {!parts.length && !ticket.partsHold && <p className="text-xs text-slate-400">مفيش قطع على التذكرة لسه.</p>}
      </Box>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 💰 الحساب */}
        <Box icon={Wallet} title="الحساب" action={goMoney}>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div><p className="text-[11px] text-slate-500">الإجمالي</p><p className="font-black">{fmt(ticketDue(ticket) || ticket.estimatedCost)} ج</p></div>
            <div><p className="text-[11px] text-slate-500">المدفوع</p><p className="font-black text-emerald-600">{fmt(ticket.totalPaid)} ج</p></div>
            <div><p className="text-[11px] text-slate-500">المتبقي</p><p className={`font-black ${ticketRemaining(ticket) > 0 ? 'text-amber-600' : ''}`}>{fmt(ticketRemaining(ticket))} ج</p></div>
          </div>
          {ticket.linkedInvoiceNumber && <p className="text-xs text-emerald-600 mt-2 font-bold">مرتبطة بالفاتورة #{ticket.linkedInvoiceNumber}</p>}
        </Box>

        {/* 🕘 آخر اللي حصل */}
        <Box icon={History} title="آخر اللي حصل" action={<button type="button" onClick={() => setTicketTab('follow')} className="text-xs font-bold text-teal-600 hover:underline">المتابعة كلها</button>}>
          {history.length ? (
            <ul className="space-y-2">
              {history.map((h, i) => (
                <li key={i} className="text-xs">
                  <p className="text-slate-700 dark:text-slate-200">{h.action}</p>
                  <p className="text-slate-400 mt-0.5">{h.by ? `${h.by} · ` : ''}{h.timestamp ? formatDate(h.timestamp) : ''}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-slate-400">مفيش حركة لسه.</p>}
        </Box>
      </div>
    </div>
  );
}
