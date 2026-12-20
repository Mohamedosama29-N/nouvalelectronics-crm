import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
vi.mock('../../firebase/config', () => ({ db: {} }));
const { TicketCharges } = await import('../../components/tickets/TicketCharges.jsx');

describe('TicketCharges renders', () => {
  it('shows parts, fees, tax and the grand total', () => {
    const html = renderToString(React.createElement(TicketCharges, {
      ticket: { id: 't1', status: 'in_progress', totalCost: 500, spareParts: [{ price: 500 }], fees: [{ id: 'f', label: 'فك وتركيب', amount: 150 }], taxEnabled: true, taxRate: 14, totalPaid: 100 },
      systemSettings: { taxRate: 14, installationFees: [{ id: 'a', label: 'فك وتركيب', value: 150 }] },
      appUser: { role: 'admin' },
    }));
    expect(html).toContain('الإجمالي للعميل');
    expect(html).toContain('720');
    expect(html).toContain('620');
  });
});
