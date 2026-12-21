import { describe, it, expect } from 'vitest';
import { buildMaintenanceStats, ticketPaymentsOf, ticketPartsAsTxs, buildPartsOut, addMaintenanceToSeries, topProductsFrom } from '../liveStats';

const now = new Date('2026-12-21T12:00:00');
const iso = (d) => new Date(d).toISOString();

describe('فلوس الصيانة على الداشبورد', () => {
  const tickets = [
    { id: 'a', paymentHistory: [{ amount: 300, date: iso('2026-12-21T09:00:00') }, { amount: 200, date: iso('2026-12-18T10:00:00') }] },
    { id: 'b', totalPaid: 150, updatedAt: iso('2026-12-20T15:00:00') }, // تذكرة قديمة من غير سجل دفعات
    { id: 'c', isDeleted: true, paymentHistory: [{ amount: 999, date: iso('2026-12-21T09:00:00') }] },
    { id: 'd', paymentHistory: [{ amount: 50, date: iso('2026-11-25T09:00:00') }] },
  ];
  it('بيجمع الدفعات بتاريخها ويتجاهل المحذوف', () => {
    const r = buildMaintenanceStats(tickets, now);
    expect(r.today).toBe(300);
    expect(r.yesterday).toBe(150);
    expect(r.week).toBe(650);
    expect(r.monthToDate).toBe(650);
    expect(ticketPaymentsOf(tickets[2])).toEqual([]);
  });
  it('عمود الصيانة في الرسم', () => {
    const s = addMaintenanceToSeries([{ name: '12-21', sales: 10 }, { name: '12-20', sales: 0 }], tickets, 'week', now);
    expect(s[0].maintenance).toBe(300);
    expect(s[1].maintenance).toBe(150);
  });
});

describe('قطع خرجت', () => {
  const tickets = [{ id: 't1', assignedCenter: 'b1', spareParts: [
    { id: 'p1', name: 'كمبروسر', quantity: 2, price: 500, stockDeducted: true, addedAt: iso('2026-12-21T08:00:00') },
    { id: 'manual-1', name: 'شغل يدوي', quantity: 1, price: 100, stockDeducted: false, addedAt: iso('2026-12-21T08:00:00') },
  ] }];
  const txs = [
    { type: 'sell', timestamp: iso('2026-12-19T10:00:00'), items: [{ name: 'كارت', quantity: 1, price: 1500 }, { name: 'تركيب', isService: true, price: 200 }] },
    // فاتورة التذكرة بعدين: القطعة المتخصمة قبل كده متتعدش تاني
    { type: 'sell', timestamp: iso('2026-12-21T11:00:00'), items: [{ name: 'كمبروسر', quantity: 2, price: 500, stockDeducted: true }] },
  ];
  it('بيعد قطع التذاكر المتخصمة + أصناف الفواتير من غير الخدمات ولا التكرار', () => {
    const tt = ticketPartsAsTxs(tickets);
    expect(tt).toHaveLength(1);
    const r = buildPartsOut(txs, tt, now);
    expect(r.today).toMatchObject({ qty: 2, fromTickets: 2, fromPos: 0 });
    expect(r.monthToDate).toMatchObject({ qty: 3, value: 2500, fromTickets: 2, fromPos: 1 });
    expect(topProductsFrom([...txs, ...tt], 5, 'qty')[0]).toMatchObject({ name: 'كمبروسر' });
  });
});
