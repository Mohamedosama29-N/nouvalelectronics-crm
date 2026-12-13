import { describe, expect, it, vi, beforeEach } from 'vitest';

let INV = [];
vi.mock('../../firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  limit: (n) => ({ t: 'limit', n }),
  where: (f, op, v) => ({ t: 'where', f, op, v }),
  query: (_c, ...cs) => cs,
  getDocs: async (cs) => {
    let rows = INV;
    for (const c of cs) {
      if (c.t !== 'where') continue;
      if (c.op === 'in') rows = rows.filter((r) => c.v.includes(r[c.f]));
      if (c.op === 'array-contains-any') rows = rows.filter((r) => (r[c.f] || []).some((x) => c.v.includes(x)));
    }
    return { size: rows.length, docs: rows.map((r) => ({ id: r.id, data: () => r })) };
  },
}));
const { resolveProductCode } = await import('../productCodeLookup');

beforeEach(() => {
  INV = [
    { id: 'a', name: 'فرشة كبيرة', serialNumber: '4403A', quantity: 5, warehouseId: 'main', searchTokens: ['فرشة', 'كبيرة', '4403a'] },
    { id: 'b', name: 'كارت تكييف', serialNumber: '2024', quantity: 3, warehouseId: 'main', searchTokens: ['كارت', 'تكييف', '2024'] },
    { id: 'c', name: 'موتور', serialNumber: 4403, quantity: 2, warehouseId: 'main', searchTokens: ['موتور', '4403'] },
  ];
});

describe('resolveProductCode', () => {
  it('a year-like fragment in the code no longer links a different product', async () => {
    const r = await resolveProductCode('كارتة غسالة موديل 2024', 'main');
    expect(r.status).not.toBe('exact');
  });
  it('description + serial links only when the name fits', async () => {
    expect((await resolveProductCode('الفرشة كبيرة -4403A', 'main')).item?.id).toBe('a');
  });
  it('numeric serial stored as number is found', async () => {
    expect((await resolveProductCode('4403', 'main')).item?.id).toBe('c');
  });
  it('linkedSerial wins over the text', async () => {
    expect((await resolveProductCode('أي كلام', 'main', { linkedSerial: '4403A' })).item?.id).toBe('a');
  });
});

describe('description + short serial (user report: "غطاء الغلاية -920")', () => {
  it('links the item whose serial is 920 and whose name fits the description', async () => {
    INV.push({ id: 'k', name: 'غطاء غلاية', serialNumber: '920', quantity: 4, warehouseId: 'main', searchTokens: ['غطاء', 'غلاية', '920'] });
    INV.push({ id: 'z', name: 'موتور خلاط', serialNumber: '920', quantity: 1, warehouseId: 'b9', searchTokens: ['موتور', '920'] });
    const r = await resolveProductCode('غطاء الغلاية -920', 'main');
    expect(r.status).toBe('exact');
    expect(r.item.id).toBe('k');
  });
});
