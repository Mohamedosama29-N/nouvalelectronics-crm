import { describe, expect, it } from 'vitest';
import { txAmount, txPaid, txRemaining, paymentsOf, paidByMethod, computeInvoiceTotals } from '../money';
import { shiftExpected } from '../../ai/accounts';
import { canDo, pendingActionConflicts } from '../permissions';
import { serialQueryValues, describeMatchResult } from '../productCodeMatch';

const at = (h, m = 0) => new Date(2026, 11, 10, h, m);

describe('money', () => {
  it('txAmount: finalTotal 0 stays 0, falls back to total, parses text', () => {
    expect(txAmount({ finalTotal: 0, total: 500 })).toBe(0);
    expect(txAmount({ total: 40 })).toBe(40);
    expect(txAmount({ finalTotal: '1,250' })).toBe(1250);
    expect(txAmount({ finalTotal: 'x' })).toBe(0);
  });
  it('paid / remaining', () => {
    expect(txPaid({ finalTotal: 100 })).toBe(100);
    expect(txPaid({ finalTotal: 100, totalPaid: 30 })).toBe(30);
    expect(txRemaining({ finalTotal: 100, totalPaid: 30 })).toBe(70);
    expect(txRemaining({ finalTotal: 100, totalPaid: 30, remaining: 70 })).toBe(70);
  });
  it('split payment is broken down by method', () => {
    const t = { finalTotal: 1000, paymentMethod: 'split', paymentSplit: { cash: 600, card: 400 }, timestamp: at(10) };
    expect(paidByMethod(t)).toEqual({ cash: 600, card: 400 });
    expect(paymentsOf(t)).toHaveLength(2);
  });
  it('invoice totals: services not discounted, warranty parts free, 0% tax respected', () => {
    const cart = [{ price: 100, quantity: 2 }, { price: 50, isService: true }, { price: 300, underWarranty: true }];
    expect(computeInvoiceTotals(cart, { discount: 10, discountType: 'percent', taxEnabled: true }, { taxRate: 0 }).finalTotal).toBe(180 + 50);
    expect(computeInvoiceTotals(cart, { taxEnabled: true }, {}).finalTotal).toBe(Math.round(200 * 1.14 + 50));
  });
});

describe('shift cash', () => {
  it('counts the cash part of split invoices and installments collected during the shift', () => {
    const s = shiftExpected({ openingCash: 0, operator: 'سارة', openedAt: at(9) }, [
      { id: 'a', type: 'sell', operator: 'سارة', paymentMethod: 'split', paymentSplit: { cash: 600, card: 400 }, finalTotal: 1000, timestamp: at(10),
        paymentHistory: [{ amount: 600, method: 'cash', date: at(10).toISOString(), by: 'سارة' }, { amount: 400, method: 'card', date: at(10).toISOString(), by: 'سارة' }] },
      { id: 'old', type: 'sell', operator: 'علي', finalTotal: 900, timestamp: new Date(2026, 10, 1),
        paymentHistory: [{ amount: 300, method: 'cash', date: new Date(2026, 10, 1).toISOString(), by: 'علي' }, { amount: 200, method: 'cash', date: at(11).toISOString(), by: 'سارة' }] },
    ]);
    expect(s).toMatchObject({ cashSales: 800, otherSales: 400, expected: 800, invoices: 1 });
  });
});

describe('action permissions', () => {
  const base = { role: 'warehouse_manager', permissions: { viewPOS: true, makeSale: false, viewInventory: true } };
  it('legacy users keep working until the admin reviews their permissions', () => {
    expect(canDo(base, 'makeSale')).toBe(true);
    expect(pendingActionConflicts(base.permissions, 0).map((c) => c.key)).toContain('makeSale');
  });
  it('after review an explicit false blocks', () => {
    expect(canDo({ ...base, permsVersion: 2 }, 'makeSale')).toBe(false);
    expect(pendingActionConflicts(base.permissions, 2)).toEqual([]);
  });
  it('missing keys fall back to role defaults, admin always allowed', () => {
    expect(canDo({ role: 'technician', permissions: {} }, 'addInventoryItem')).toBe(false);
    expect(canDo({ role: 'technician', permissions: {} }, 'addTicket')).toBe(true);
    expect(canDo({ role: 'admin' }, 'restoreData')).toBe(true);
  });
});

describe('product code', () => {
  it('numeric codes also query the number form', () => {
    expect(serialQueryValues('4403')).toContain(4403);
    expect(serialQueryValues('0443')).not.toContain(443);
  });
  it('elsewhere message names the warehouse', () => {
    const msg = describeMatchResult({ status: 'elsewhere', candidates: [{ name: 'فرشة', warehouseId: 'main', quantity: 3 }] }, 'X', () => 'الرئيسي');
    expect(msg).toContain('الرئيسي');
    expect(msg).toContain('فرشة');
  });
});

import { classifyTextMatches, codeLikeTokens, containsAllWords, descriptiveWords } from '../productCodeMatch';

describe('product code matching is strict', () => {
  it('a code is not matched inside a longer serial or word', () => {
    expect(containsAllWords('موتور 14403', '4403')).toBe(false);
    expect(containsAllWords('موتور 4403', '4403')).toBe(true);
    expect(containsAllWords('فرشة كبيرة 4403A', 'الفرشة الكبيرة')).toBe(true);
  });
  it('short fragments only count when the code has a description', () => {
    expect(codeLikeTokens('4403A 2024')).toEqual(['4403A', '2024']);
    expect(codeLikeTokens('-220 MX')).toEqual([]);
    expect(codeLikeTokens('غطاء الغلاية -920')).toEqual(['920']);
  });
  it('descriptive words are extracted for name verification', () => {
    expect(descriptiveWords('الفرشة كبيرة -4403A')).toEqual(['فرشه', 'كبيره']);
  });
  it('containing match on a different serial is not picked', () => {
    const items = [{ id: '1', name: 'موتور غسالة', serialNumber: '14403' }];
    expect(classifyTextMatches(items, '4403').status).toBe('none');
  });
});
