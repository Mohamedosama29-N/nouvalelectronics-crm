import { describe, expect, it } from 'vitest';
import { createLocalClient } from '../../../server/sqliteLocal.js';
import { commit, ensureSchema, importDocs, readDoc, runAggregate, runQuery } from '../../../server/dbCore.js';
import { readScope, scopeQuery } from '../../../server/handler.js';

const cashier = { id: 'e1', role: 'sales', assignedWarehouseId: 'b1', permissions: {} };

describe('branch isolation on reads', () => {
  it('scopes a branch cashier, not admins/accountants/finance', () => {
    expect(readScope(cashier)).toBe('b1');
    expect(readScope({ role: 'admin' })).toBe(null);
    expect(readScope({ role: 'accountant' })).toBe(null);
    expect(readScope({ ...cashier, permissions: { viewAllInvoices: true } })).toBe(null);
  });
  it('a client-sent __scope is ignored', () => {
    expect(scopeQuery({ parent: 'transactions', __scope: { f: 'warehouseId', v: 'main' } }, { role: 'admin' }).__scope).toBeUndefined();
    expect(scopeQuery({ parent: 'customers' }, cashier).__scope).toBeUndefined();
  });
  it('query and aggregate only see the branch', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [
      { path: 'transactions/a', data: { type: 'sell', finalTotal: 100, warehouseId: 'b1' } },
      { path: 'transactions/b', data: { type: 'sell', finalTotal: 900, warehouseId: 'main' } },
      { path: 'transactions/c', data: { type: 'sell', finalTotal: 50 } },
    ]);
    const q = scopeQuery({ parent: 'transactions', filters: [] }, cashier);
    const r = JSON.parse(await runQuery(c, q));
    expect(r.docs.map((d) => d.p)).toEqual(['transactions/a']);
    const agg = await runAggregate(c, q, { t: { kind: 'sum', field: 'finalTotal' } });
    expect(Number(agg.t)).toBe(100);
  });
  it('inventory going below zero gets flagged', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'inventory/x', data: { quantity: 1 } }]);
    await commit(c, { writes: [{ type: 'update', path: 'inventory/x', data: { quantity: -2 } }] });
    expect((await readDoc(c, 'inventory/x')).stockNegative).toBe(true);
    await commit(c, { writes: [{ type: 'update', path: 'inventory/x', data: { quantity: 3 } }] });
    expect((await readDoc(c, 'inventory/x')).stockNegative).toBeUndefined();
  });
});
