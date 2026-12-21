// @ts-check
// 👣 «الخطوة الجاية» في التذكرة: بدل قايمة فيها 25 حالة يختار منها الموظف، بنقترح زرار أو اتنين
// حسب الحالة الحالية (والقايمة الكاملة لسه موجودة لأي حالة تانية).
import { TICKET_TERMINAL_STATUSES } from '../constants/tickets';

/** @type {Record<string, { hint: string, next: { status: string, label: string }[] }>} */
export const NEXT_STEPS = {
  created: { hint: 'الجهاز لسه ما اتستلمش', next: [{ status: 'received_maintenance', label: 'استلمت الجهاز' }] },
  received_maintenance: { hint: 'الجهاز تحت الفحص — حدّد التكلفة أو كمّل الصيانة', next: [{ status: 'waiting_customer_approval_cost', label: 'ابعت التكلفة للعميل' }, { status: 'maintenance_done', label: 'الصيانة خلصت' }] },
  waiting_customer_approval_cost: { hint: 'مستنيين رد العميل على التكلفة', next: [{ status: 'customer_approved_cost', label: 'العميل وافق' }, { status: 'rejected_by_customer', label: 'العميل رفض' }] },
  customer_approved_cost: { hint: 'العميل وافق — ابدأ الصيانة', next: [{ status: 'maintenance_after_approval', label: 'بدأت الصيانة' }] },
  maintenance_after_approval: { hint: 'تحت الصيانة', next: [{ status: 'maintenance_done', label: 'الصيانة خلصت' }, { status: 'waiting_spare_parts', label: 'محتاج قطع غيار' }] },
  waiting_spare_parts: { hint: 'مستنيين قطع غيار — شوف حالتها تحت', next: [{ status: 'maintenance_after_approval', label: 'القطع وصلت — كمّل الصيانة' }, { status: 'spare_parts_unavailable', label: 'القطع مش متوفرة' }] },
  spare_parts_unavailable: { hint: 'القطع مش متوفرة — بلّغ العميل', next: [{ status: 'contacted_customer', label: 'كلّمت العميل' }] },
  sent_to_factory: { hint: 'الجهاز في المصنع', next: [{ status: 'factory_maintenance_done', label: 'المصنع خلّص' }, { status: 'factory_rejected', label: 'المصنع رفض' }] },
  factory_maintenance_done: { hint: 'المصنع خلّص — مستنيين الجهاز يرجع', next: [{ status: 'sent_from_factory', label: 'الجهاز رجع من المصنع' }] },
  sent_from_factory: { hint: 'الجهاز رجع — بلّغ العميل', next: [{ status: 'contacted_customer', label: 'كلّمت العميل ييجي يستلم' }] },
  factory_rejected: { hint: 'المصنع رفض — بلّغ العميل', next: [{ status: 'contacted_customer', label: 'كلّمت العميل' }] },
  maintenance_done: { hint: 'الصيانة خلصت — بلّغ العميل ييجي يستلم', next: [{ status: 'contacted_customer', label: 'كلّمت العميل' }, { status: 'delivered_to_customer', label: 'اتسلّم للعميل' }] },
  technical_reviewed: { hint: 'اتراجعت فنياً — بلّغ العميل', next: [{ status: 'contacted_customer', label: 'كلّمت العميل' }] },
  financial_reviewed: { hint: 'اتراجعت مالياً — بلّغ العميل', next: [{ status: 'contacted_customer', label: 'كلّمت العميل' }] },
  contacted_customer: { hint: 'العميل اتبلّغ — مستنيينه يستلم', next: [{ status: 'delivered_to_customer', label: 'اتسلّم للعميل' }] },
  waiting_shipping_company: { hint: 'مستنيين شركة الشحن', next: [{ status: 'shipped_asc', label: 'اتشحن' }] },
  shipped_asc: { hint: 'اتشحن', next: [{ status: 'delivered_asc', label: 'اتسلّم' }] },
};

/**
 * @param {any} ticket
 * @returns {{ hint: string, next: { status: string, label: string }[], done: boolean }}
 */
export function nextStepOf(ticket) {
  const s = ticket?.status || 'created';
  if (TICKET_TERMINAL_STATUSES.includes(s)) return { hint: 'التذكرة خلصت', next: [], done: true };
  const base = NEXT_STEPS[s] || { hint: '', next: [] };
  // التذكرة متوقفة على قطع من المخزن: «القطع وصلت» مايتعرضش غير لما المخزن يوافق فعلاً
  if (ticket?.partsHold?.status === 'waiting' && s === 'waiting_spare_parts') {
    return { hint: 'مستنيين المخزن يوافق على القطع المطلوبة', next: base.next.filter((n) => n.status !== 'maintenance_after_approval'), done: false };
  }
  return { ...base, done: false };
}
