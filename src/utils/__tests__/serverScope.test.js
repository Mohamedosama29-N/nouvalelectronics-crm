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
    expect(scopeQuery({ parent: 'customers', filters: [{ f: 'phone', op: '==', v: '0100' }] }, cashier).__scope).toBeUndefined();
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

describe('optimistic commits under concurrency', () => {
  it('50 parallel increments on the same doc all land exactly once', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'inventory/hot', data: { quantity: 0 } }]);
    // نفس الصنف بيتباع من 50 جهاز في نفس اللحظة
    await Promise.all(Array.from({ length: 50 }, () => commit(c, { writes: [{ type: 'update', path: 'inventory/hot', data: { quantity: { __op: { kind: 'increment', n: 1 } } } }] })));
    const d = await readDoc(c, 'inventory/hot');
    expect(d.quantity).toBe(50);
  });
  it('the same commit id is applied once', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    const w = { writes: [{ type: 'set', path: 'customers/x', data: { n: 1 } }], id: 'abc' };
    const r1 = await commit(c, w); const r2 = await commit(c, w);
    expect(r1.duplicate).toBeUndefined(); expect(r2.duplicate).toBe(true);
  });
  it('a stale client read is rejected', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'customers/y', data: { n: 1 } }]);
    await expect(commit(c, { writes: [{ type: 'update', path: 'customers/y', data: { n: 2 } }], reads: [{ path: 'customers/y', ver: 999 }] })).rejects.toThrow();
  });
});
