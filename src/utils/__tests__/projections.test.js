import { describe, it, expect } from 'vitest';
import { createLocalClient } from '../../../server/sqliteLocal.js';
import { ensureSchema, importDocs, commit } from '../../../server/dbCore.js';
import { branchReport, dailyStats } from '../../../server/reports.js';
import { tsFromMillis } from '../../firebase/turso/wire.js';

// جداول التقارير بتتحدّث لوحدها مع أي حفظ/تعديل/مسح
describe('report tables (sales_facts / ticket_facts)', () => {
  it('stay in sync with every write and feed the reports', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    const now = tsFromMillis(Date.now());
    await importDocs(c, [{ path: 'transactions/a', data: { type: 'sell', warehouseId: 'b1', finalTotal: 1140, taxAmount: 140, timestamp: now, items: [{ price: 1000, cost: 600, quantity: 1 }, { price: 5, quantity: 1 }] } }]);
    let { rows } = await c.execute('SELECT * FROM sales_facts', []);
    expect(rows[0]).toMatchObject({ id: 'a', wh: 'b1', total: 1140, tax: 140, cost: 600, missing_cost: 1 });
    await commit(c, { writes: [{ path: 'transactions/a', type: 'update', data: { finalTotal: 1200 } }] });
    ({ rows } = await c.execute('SELECT total FROM sales_facts WHERE id = ?', ['a']));
    expect(rows[0].total).toBe(1200);
    await commit(c, { writes: [{ path: 'tickets/t', type: 'set', data: { assignedCenter: 'b1', status: 'created', createdAt: now, grandTotal: 300 } }] });
    const [r] = await branchReport(c, {});
    expect(r).toMatchObject({ warehouseId: 'b1', invoices: 1, revenue: 1200, cost: 600, tickets: 1 });
    const d = await dailyStats(c, { warehouseId: 'b1' });
    expect(d).toMatchObject({ invoices: 1, sales: 1200, newTickets: 1 });
    await commit(c, { writes: [{ path: 'transactions/a', type: 'delete' }] });
    ({ rows } = await c.execute('SELECT COUNT(*) AS n FROM sales_facts', []));
    expect(rows[0].n).toBe(0);
  });
  it('backfills existing data on first start', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await c.execute("DELETE FROM sales_facts", []); await c.execute("UPDATE meta SET v = '0' WHERE k = 'proj_v'", []);
    await importDocs(c, [{ path: 'transactions/z', data: { type: 'sell', finalTotal: 50, timestamp: tsFromMillis(Date.now()), items: [] } }]);
    await c.execute("DELETE FROM sales_facts", []);
    const { backfillProjections } = await import('../../../server/projections.js');
    expect(await backfillProjections(c)).toBe(true);
    const { rows } = await c.execute('SELECT COUNT(*) AS n FROM sales_facts', []);
    expect(rows[0].n).toBe(1);
  });
});
