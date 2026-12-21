import { describe, it, expect } from 'vitest';
import { checkSale, checkTicketPayments } from '../../../server/validate.js';
import { signSession } from '../../../server/session.js';

const env = { SESSION_SECRET: 'test-secret-test-secret-test-secret-1' };
const cashier = { id: 'c', role: 'sales', limits: { maxDiscountPercent: 10 } };
const settings = { installationFees: [{ id: 'f1', value: 150 }] };
const sale = (o = {}) => ({ type: 'sell', items: [{ price: 1000, quantity: 1 }], discount: 0, taxEnabled: true, taxAmount: 140, finalTotal: 1140, totalPaid: 1140, ...o });

describe('server: sale validation', () => {
  it('accepts a correct invoice (tax + install fee + service + warranty line)', () => {
    expect(() => checkSale(sale(), cashier, settings, env)).not.toThrow();
    expect(() => checkSale(sale({ installationFeeId: 'f1', finalTotal: 1290, totalPaid: 1290 }), cashier, settings, env)).not.toThrow();
    const items = [{ price: 1000, quantity: 1 }, { price: 300, quantity: 1, underWarranty: true }, { price: 100, quantity: 1, isService: true }];
    expect(() => checkSale(sale({ items, finalTotal: 1240, totalPaid: 0 }), cashier, settings, env)).not.toThrow();
  });
  it('rejects a tampered total', () => {
    expect(() => checkSale(sale({ finalTotal: 10, totalPaid: 10 }), cashier, settings, env)).toThrow(/مش مطابق/);
    expect(() => checkSale(sale({ taxEnabled: false }), cashier, settings, env)).toThrow(/الضريبة/);
    expect(() => checkSale(sale({ totalPaid: 5000 }), cashier, settings, env)).toThrow(/المدفوع/);
  });
  it('discount above the employee limit needs a server-signed manager approval', () => {
    const d = sale({ discount: 30, discountType: 'percent', taxAmount: 98, finalTotal: 798, totalPaid: 798 });
    expect(() => checkSale(d, cashier, settings, env)).toThrow(/موافقة مدير/);
    expect(() => checkSale({ ...d, discountApprovedBy: 'مدير', discountApprovedById: 'm' }, cashier, settings, env)).toThrow(); // اسم مكتوب من المتصفح مش كفاية
    const tok = signSession({ sub: 'm', kind: 'discount', pct: 30 }, env, 1);
    expect(() => checkSale({ ...d, discountApprovalToken: tok }, cashier, settings, env)).not.toThrow();
    const small = signSession({ sub: 'm', kind: 'discount', pct: 15 }, env, 1);
    expect(() => checkSale({ ...d, discountApprovalToken: small }, cashier, settings, env)).toThrow();
    expect(() => checkSale(d, { id: 'a', role: 'admin' }, settings, env)).not.toThrow();
  });
  it('ticket payments must match history', () => {
    expect(() => checkTicketPayments({ totalPaid: 150, paymentHistory: [{ amount: 100 }, { amount: 50 }] })).not.toThrow();
    expect(() => checkTicketPayments({ totalPaid: '0150', paymentHistory: [{ amount: 100 }, { amount: 50 }] })).not.toThrow();
    expect(() => checkTicketPayments({ totalPaid: 1500, paymentHistory: [{ amount: 150 }] })).toThrow();
    expect(() => checkTicketPayments({ totalPaid: { __op: 'inc', v: 5 }, paymentHistory: [] })).not.toThrow();
    // تذكرة قديمة: عليها 300 مدفوعين قبل سجل الدفعات — دفعة 100 جديدة لازم تتقبل
    expect(() => checkTicketPayments({ totalPaid: 400, paymentHistory: [{ amount: 100 }] }, { totalPaid: 300, paymentHistory: [] })).not.toThrow();
    expect(() => checkTicketPayments({ totalPaid: 900, paymentHistory: [{ amount: 100 }] }, { totalPaid: 300, paymentHistory: [] })).toThrow();
  });
});
