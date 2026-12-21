// 📦 القطع المطلوبة للتذكرة ولسه ما اتضافتش — عشان الكول سنتر يتابع مع العميل
// (قبل كده القطعة ماكانتش بتظهر في التذكرة غير بعد ما المخزن يوافق ويصرفها؛ وقت الانتظار كان
// ظاهر «متوقفة على قطع الغيار» بس، من غير اسم القطعة ولا بقالها قد إيه ولا مين المسؤول)
// بيجمع النوعين: طلبات «مالوش مخزن» من المخزن (transfers) + طلبات مركز الصيانة (partRequests)
import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { waitingAge } from '../../utils/partsRequest';
import { REQ_STATUS as STATUS, requestedPartsRows } from '../../utils/requestedParts';

/** @param {{ ticket: any, warehouseMap?: Record<string, any>, compact?: boolean }} props */
export function TicketRequestedParts({ ticket, warehouseMap = {}, compact = false }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const whName = (id) => { const v = warehouseMap?.[id]; return (typeof v === 'string' ? v : v?.name) || (id === 'main' ? 'المخزن الرئيسي' : id); };
  const holdKey = JSON.stringify(ticket?.partsHold || null);
  useEffect(() => {
    if (!ticket?.id) return undefined;
    let alive = true;
    Promise.all([
      getDocs(query(collection(db, 'transfers'), where('ticketId', '==', ticket.id), limit(50))).catch(() => ({ docs: [] })),
      getDocs(query(collection(db, 'partRequests'), where('ticketId', '==', ticket.id), limit(50))).catch(() => ({ docs: [] })),
    ]).then(([a, b]) => {
      if (!alive) return;
      const list = (s) => s.docs.map((d) => ({ id: d.id, ...d.data() }));
      setRows(requestedPartsRows(list(a), list(b), whName));
    });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- بيتحدّث لما حالة القطع على التذكرة تتغير
  }, [ticket?.id, holdKey]);

  if (!rows) return compact ? null : <p className="text-xs text-slate-400">بيحمّل القطع المطلوبة…</p>;
  const shown = compact ? rows.filter((r) => STATUS[r.status]?.open !== false || r.status === 'rejected') : rows;
  if (!shown.length) return compact ? null : <p className="text-xs text-slate-400">مفيش قطع مطلوبة من المخزن للتذكرة دي.</p>;
  return (
    <div className="space-y-2" data-testid="requested-parts">
      {shown.map((r) => {
        const st = STATUS[r.status] || { text: r.status, cls: 'bg-slate-50 text-slate-600 border-slate-200' };
        const age = st.open ? waitingAge(r.at) : null;
        return (
          <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
            <span className="font-bold text-sm text-slate-800 dark:text-slate-100">{r.name}</span>
            <span className="text-xs text-slate-500">× {r.qty}</span>
            {r.serial && <span className="text-[11px] font-mono text-slate-400" dir="ltr">{r.serial}</span>}
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.text}{age ? ` · ${age.text}` : ''}</span>
            <span className="text-[11px] text-slate-500 ms-auto">من {r.from}{r.by ? ` · طلبها ${r.by}` : ''}</span>
            {r.reason && <span className="w-full text-[11px] text-rose-600">السبب: {r.reason}</span>}
          </div>
        );
      })}
    </div>
  );
}
