import { describe, expect, it } from 'vitest';
import { ticketTotals, ticketDue, ticketRemaining, ticketMoneyPatch } from '../ticketTotals';
import { computeInvoiceTotals } from '../money';

const t = { totalCost: 500, spareParts: [{ price: 500, quantity: 1 }], fees: [{ label: 'فك وتركيب', amount: 150 }], taxEnabled: true, taxRate: 14, totalPaid: 100 };

describe('ticket totals (parts + install/removal + tax)', () => {
  it('tax on parts only by default', () => {
    expect(ticketTotals(t)).toMatchObject({ parts: 500, feesTotal: 150, taxAmount: 70, grandTotal: 720 });
    expect(ticketRemaining({ ...t, grandTotal: 720 })).toBe(620);
  });
  it('tax on fees too when chosen', () => {
    expect(ticketTotals({ ...t, taxOnFees: true }).grandTotal).toBe(Math.round(650 * 1.14));
  });
  it('old tickets without charges keep using the parts total', () => {
    expect(ticketDue({ totalCost: 300 })).toBe(300);
    expect(ticketMoneyPatch({ totalCost: 300, totalPaid: 50 })).toEqual({ remaining: 250 });
  });
  it('the POS invoice made from the ticket has the same total', () => {
    for (const taxOnFees of [false, true]) {
      const x = ticketTotals({ ...t, taxOnFees });
      const cart = [{ price: 500, quantity: 1, noStock: true }, { price: 150, quantity: 1, isService: true, taxable: taxOnFees }];
      expect(computeInvoiceTotals(cart, { taxEnabled: true, taxRate: 14 }, { taxRate: 10 }).finalTotal).toBe(x.grandTotal);
    }
  });
});
