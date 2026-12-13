import { describe, expect, it } from 'vitest';
import { makeAuthorizer } from '../../../server/rules.js';

const run = (emp, writes, state = {}) => () => makeAuthorizer(emp)(writes, (p) => state[p] ?? null);
const cashier = { id: 'e1', role: 'sales', permissions: { viewPOS: true } };

describe('server rules', () => {
  it('a cashier can record a payment on an invoice', () => {
    expect(run(cashier, [{ path: 'transactions/t1', type: 'update', data: { totalPaid: 100, remaining: 0, paymentHistory: [] } }], { 'transactions/t1': { finalTotal: 100 } })).not.toThrow();
  });
  it('a cashier cannot change the total of an existing invoice', () => {
    expect(run(cashier, [{ path: 'transactions/t1', type: 'update', data: { finalTotal: 1 } }], { 'transactions/t1': { finalTotal: 100 } })).toThrow();
  });
  it('a reviewed user with makeSale=false cannot create a sale', () => {
    const u = { ...cashier, permsVersion: 2, permissions: { viewPOS: true, makeSale: false } };
    expect(run(u, [{ path: 'transactions/t2', type: 'set', data: { type: 'sell', finalTotal: 5 } }])).toThrow();
    expect(run(cashier, [{ path: 'transactions/t2', type: 'set', data: { type: 'sell', finalTotal: 5 } }])).not.toThrow();
  });
});
