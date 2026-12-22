import { describe, it, expect } from 'vitest';
import { viewWarehouseOf, canViewMain, NO_BRANCH } from '../branch';
import { mustRequestParts } from '../partsRules';
import { readScope, ticketScope } from '../../../server/handler.js';
import { makeAuthorizer } from '../../../server/rules.js';

describe('«يشوف المخزن الرئيسي» = عرض بس', () => {
  const nb = { id: 'u1', name: 'x', role: 'sales', assignedWarehouseId: NO_BRANCH, permissions: { viewMainWarehouse: true, makeSale: true } };
  it('بيشوف بيانات الرئيسي (قراءة)', () => {
    expect(canViewMain(nb)).toBe(true);
    expect(viewWarehouseOf(nb)).toBe('main');
    expect(readScope(nb)).toBe('main');
    expect(ticketScope(nb)[0]).toEqual(['assignedCenter', 'main', true]);
  });
  it('بس مايسحبش من المخزن: لازم طلب تحويل (الشاشة والسيرفر)', () => {
    expect(mustRequestParts(nb)).toBe(true);
    const authorize = makeAuthorizer(nb);
    const tryWrite = () => authorize([{ type: 'update', path: 'inventory/i1', data: { quantity: 4 } }], () => ({ quantity: 5 }));
    expect(tryWrite).toThrow(/طلب تحويل/);
  });
  it('من غير الصلاحية: مش بيشوف الرئيسي، وصاحب الفرع زي ما هو', () => {
    expect(viewWarehouseOf({ ...nb, permissions: {} })).toBe(NO_BRANCH);
    expect(viewWarehouseOf({ ...nb, assignedWarehouseId: 'b1' })).toBe('b1');
    expect(mustRequestParts({ ...nb, assignedWarehouseId: 'b1', permissions: {} })).toBe(false);
  });
  it('مركز الصيانة بيشوف تذاكر مركزه', () => {
    const any = ticketScope({ id: 'c', name: 'احمد علي', role: 'maintenance_center', assignedWarehouseId: NO_BRANCH, maintenanceCenter: 'مركز المعادي', permissions: {} });
    expect(any).toContainEqual(['assignedMaintenanceCenter', 'مركز المعادي']);
  });
});

describe('«مالوش مخزن» بيشيل قطعة من تذكرته', () => {
  const tech = { id: 'u2', name: 'فني', role: 'technician', assignedWarehouseId: NO_BRANCH, permissions: { requestPartsOnly: true } };
  const docs = {
    'inventory/i6': { quantity: 3 },
    'tickets/t1': { spareParts: [{ id: 'i6', name: 'موتور', quantity: 1, stockDeducted: true }, { id: 'manual-1', name: 'يدوي', quantity: 1 }] },
  };
  const before = (p) => docs[p];
  const authorize = makeAuthorizer(tech);
  const ticketW = { type: 'update', path: 'tickets/t1', data: { spareParts: [{ id: 'manual-1', name: 'يدوي', quantity: 1 }] } };
  it('القطعة بترجع للمخزن (زيادة بنفس الكمية مع شيلها من التذكرة)', () => {
    expect(() => authorize([ticketW, { type: 'update', path: 'inventory/i6', data: { quantity: 4, updatedAt: 1 } }], before)).not.toThrow();
  });
  it('بس مايقدرش يزوّد أكتر، أو يزوّد من غير ما يشيل القطعة، أو يسحب', () => {
    expect(() => authorize([ticketW, { type: 'update', path: 'inventory/i6', data: { quantity: 9 } }], before)).toThrow(/طلب تحويل/);
    expect(() => authorize([{ type: 'update', path: 'inventory/i6', data: { quantity: 4 } }], before)).toThrow(/طلب تحويل/);
    expect(() => authorize([ticketW, { type: 'update', path: 'inventory/i6', data: { quantity: 2 } }], before)).toThrow(/طلب تحويل/);
    expect(() => authorize([ticketW, { type: 'update', path: 'inventory/i6', data: { quantity: 4, price: 1 } }], before)).toThrow(/طلب تحويل/);
  });
});
