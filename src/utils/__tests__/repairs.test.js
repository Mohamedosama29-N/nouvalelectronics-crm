import { describe, expect, it } from 'vitest';
import { createLocalClient } from '../../../server/sqliteLocal.js';
import { commit, ensureSchema, importDocs, readDoc } from '../../../server/dbCore.js';
import { repairTicketPayments, ticketPaymentFix, paymentsFromHistory } from '../../../server/repairs.js';
import { maintenanceRevenue } from '../../../server/reports.js';

const glued = {
  totalCost: 300, totalPaid: '0150150-10',
  history: [
    { action: 'تم إنشاء التذكرة', timestamp: '2026-12-01T10:00:00.000Z' },
    { action: 'إضافة دفعة: 150 ج', timestamp: '2026-12-02T10:00:00.000Z', by: 'سارة' },
    { action: 'إضافة دفعة: 150 ج', timestamp: '2026-12-03T10:00:00.000Z', by: 'سارة' },
    { action: 'إضافة دفعة: -10 ج', timestamp: '2026-12-04T10:00:00.000Z', by: 'علي' },
  ],
};

describe('ticket payment repair (glued strings like "0150150")', () => {
  it('rebuilds payments from the ticket history', () => {
    expect(paymentsFromHistory(glued.history).map((p) => p.amount)).toEqual([150, 150, -10]);
    expect(ticketPaymentFix(glued)).toMatchObject({ totalPaid: 290, totalCost: 300, remaining: 10 });
    expect(ticketPaymentFix({ totalCost: 300, totalPaid: 100 })).toBeNull();
  });
  it('fixes stored tickets and the maintenance revenue becomes sane', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [
      { path: 'tickets/bad', data: { ...glued, assignedCenter: 'main' } },
      { path: 'tickets/huge', data: { totalCost: 200, totalPaid: 150150150150150, assignedCenter: 'main', history: [{ action: 'إضافة دفعة: 150 ج', timestamp: new Date().toISOString() }] } },
      { path: 'tickets/ok', data: { totalCost: 100, totalPaid: 100, assignedCenter: 'main' } },
    ]);
    const r = await repairTicketPayments(c);
    expect(r.fixed).toBe(2);
    expect((await readDoc(c, 'tickets/bad')).totalPaid).toBe(290);
    expect((await readDoc(c, 'tickets/huge')).totalPaid).toBe(150);
    const m = await maintenanceRevenue(c, {});
    expect(m.total).toBeLessThan(1000);
  });
  it('money typed as text is saved as a number', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await commit(c, { writes: [{ type: 'set', path: 'tickets/t', data: { totalPaid: '150', totalCost: ' 300 ' } }] });
    const d = await readDoc(c, 'tickets/t');
    expect(d.totalPaid).toBe(150); expect(d.totalCost).toBe(300);
  });
});
