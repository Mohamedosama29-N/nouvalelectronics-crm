// 📦 حالة قطع الغيار المطلوبة للتذكرة (للموظف اللي مالوش مخزن)
import React from 'react';
import { PARTS_HOLD_LABELS } from '../../utils/partsRequest';
import { getPartsSourceName } from '../../utils/branch';

/** @param {Record<string, any>} props */
export function PartsHoldBadge({ hold, className = '' }) {
  const lab = hold?.status ? PARTS_HOLD_LABELS[hold.status] : null;
  if (!lab) return null;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${lab.cls} ${className}`}
      title={hold.status === 'rejected' && hold.rejectReason ? `السبب: ${hold.rejectReason}` : lab.text}>
      {lab.icon} {lab.text}
    </span>
  );
}

/** @param {Record<string, any>} props */
export function PartsHoldBanner({ hold }) {
  const lab = hold?.status ? PARTS_HOLD_LABELS[hold.status] : null;
  if (!lab) return null;
  const msg = hold.status === 'waiting'
    ? `التذكرة مستنية قطع غيار من ${getPartsSourceName()}. أول ما يوافق، القطع هتتضاف عليها لوحدها والتذكرة تبان «جاهزة للمتابعة».`
    : hold.status === 'ready'
      ? `${getPartsSourceName()} وافق والقطع اتضافت على التذكرة — كمّل الشغل.`
      : hold.status === 'cancelled'
        ? 'طلب القطع اتلغى. لو لسه محتاج القطعة اطلبها تاني من التذكرة.'
        : `${getPartsSourceName()} رفض طلب القطع${hold.rejectReason ? `: ${hold.rejectReason}` : ''}. اطلب قطعة تانية أو كلّم المخزن.`;
  return (
    <div className={`rounded-xl border p-3 text-sm ${lab.cls}`}>
      <b>{lab.icon} {lab.text}</b>
      <p className="text-xs mt-1 opacity-90">{msg}</p>
    </div>
  );
}
