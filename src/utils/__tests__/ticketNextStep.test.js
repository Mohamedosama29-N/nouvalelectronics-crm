import { describe, it, expect } from 'vitest';
import { nextStepOf } from '../ticketNextStep';
import { requestedPartsRows } from '../requestedParts';

describe('الخطوة الجاية في التذكرة', () => {
  it('بتقترح الحالة المنطقية', () => {
    expect(nextStepOf({ status: 'created' }).next[0].status).toBe('received_maintenance');
    expect(nextStepOf({ status: 'maintenance_done' }).next.map((n) => n.status)).toContain('contacted_customer');
    expect(nextStepOf({ status: 'delivered_to_customer' }).done).toBe(true);
  });
  it('متوقفة على المخزن: «القطع وصلت» مش بتظهر قبل الموافقة', () => {
    const s = nextStepOf({ status: 'waiting_spare_parts', partsHold: { status: 'waiting' } });
    expect(s.hint).toContain('المخزن');
    expect(s.next.some((n) => n.status === 'maintenance_after_approval')).toBe(false);
    expect(nextStepOf({ status: 'waiting_spare_parts', partsHold: { status: 'ready' } }).next[0].status).toBe('maintenance_after_approval');
  });
});

describe('القطع المطلوبة للتذكرة', () => {
  it('بيجمع طلبات المخزن وطلبات المركز، والمفتوح الأول', () => {
    const rows = requestedPartsRows(
      [{ id: 'r1', status: 'received', fromWarehouseId: 'badr', createdAt: '2026-12-01', items: [{ itemName: 'موتور', requestedQty: 1 }] },
       { id: 'r2', status: 'pending', fromWarehouseId: 'badr', createdAt: '2026-11-01', items: [{ itemName: 'كارت', requestedQty: 2 }] }],
      [{ id: 'p1', status: 'rejected', fromWarehouse: 'main', createdAt: '2026-12-02', rejectReason: 'مش متوفرة', items: [{ name: 'حساس', qty: 1 }] }],
      (id) => (id === 'badr' ? 'بدر' : 'الرئيسي'),
    );
    expect(rows[0]).toMatchObject({ name: 'كارت', qty: 2, status: 'pending', from: 'بدر' });
    expect(rows.find((r) => r.name === 'حساس')).toMatchObject({ reason: 'مش متوفرة', from: 'الرئيسي' });
    expect(rows).toHaveLength(3);
  });
});
