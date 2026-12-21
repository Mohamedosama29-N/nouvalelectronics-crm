import { describe, it, expect } from 'vitest';
import { scopeQuery, filterResult, ticketScope } from '../../../server/handler.js';

const cashier = { id: 'c1', name: 'كاشير', role: 'sales', assignedWarehouseId: 'b1', permissions: {} };
const tech = { id: 't1', name: 'فني أحمد', role: 'technician', assignedWarehouseId: 'b2', permissions: {} };
const admin = { id: 'a', role: 'admin' };
const hr = { id: 'h', role: 'sales', permissions: { manageUsers: true } };
const doc = (p, d) => ({ p, v: 1, d });

describe('server read isolation', () => {
  it('tickets: own branch OR assigned to me OR created by me', () => {
    expect(ticketScope(admin)).toBeNull();
    const q = scopeQuery({ parent: 'tickets', filters: [] }, tech);
    expect(q.__scope.any).toEqual(expect.arrayContaining([['assignedCenter', 'b2', true], ['assignedTechnician', 'فني أحمد'], ['createdBy', 't1']]));
    const json = JSON.stringify({ docs: [
      doc('tickets/1', { assignedCenter: 'b2' }),
      doc('tickets/2', { assignedCenter: 'b1' }),
      doc('tickets/3', { assignedCenter: 'b1', assignedTechnician: 'فني أحمد' }),
      doc('tickets/4', {}),
    ] });
    expect(JSON.parse(filterResult(json, tech)).docs.map((d) => d.p)).toEqual(['tickets/1', 'tickets/3']);
    expect(JSON.parse(filterResult(json, { ...tech, assignedWarehouseId: 'main' })).docs.map((d) => d.p)).toEqual(['tickets/3', 'tickets/4']);
  });

  it('warehouse manager sees tickets waiting for parts (to approve them)', () => {
    const badr = { id: 'b', name: 'مسؤول بدر', role: 'warehouse_manager', assignedWarehouseId: 'badr', permissions: {} };
    const json = JSON.stringify({ docs: [doc('tickets/1', { assignedCenter: 'main', partsHold: { status: 'waiting' } }), doc('tickets/2', { assignedCenter: 'main' })] });
    expect(JSON.parse(filterResult(json, badr)).docs.map((d) => d.p)).toEqual(['tickets/1']);
    expect(JSON.parse(filterResult(json, cashier)).docs).toHaveLength(0);
  });

  it('employees: salary hidden unless HR/finance/admin or own record', () => {
    const json = JSON.stringify({ docs: [doc('employees/x', { name: 'س', salary: 9000, limits: { maxDiscount: 5 } }), doc('employees/c1', { name: 'أنا', salary: 5000 })] });
    const out = JSON.parse(filterResult(json, cashier)).docs;
    expect(out[0].d.salary).toBeUndefined();
    expect(out[0].d.limits).toBeUndefined();
    expect(out[1].d.salary).toBe(5000);
    expect(JSON.parse(filterResult(json, hr)).docs[0].d.salary).toBe(9000);
    expect(JSON.parse(filterResult(json, admin)).docs[0].d.salary).toBe(9000);
  });

  it('customers: lookup allowed, bulk listing needs permission', () => {
    expect(() => scopeQuery({ parent: 'customers', filters: [] }, cashier)).toThrow(/عرض العملاء/);
    expect(() => scopeQuery({ parent: 'customers', filters: [], limit: 500 }, cashier)).toThrow();
    expect(() => scopeQuery({ parent: 'customers', filters: [], limit: 5, orders: [{ f: 'lastPurchase', dir: 'desc' }] }, cashier)).not.toThrow();
    expect(() => scopeQuery({ parent: 'customers', filters: [], limit: 5, start: { values: [1] } }, cashier)).toThrow();
    expect(() => scopeQuery({ parent: 'customers', filters: [{ f: 'phone', op: '==', v: '0100' }] }, cashier)).not.toThrow();
    expect(() => scopeQuery({ parent: 'customers', filters: [{ f: 'phone', op: '>=', v: '01000' }, { f: 'phone', op: '<=', v: '01000\uf8ff' }] }, cashier)).not.toThrow();
    expect(() => scopeQuery({ parent: 'customers', filters: [] }, { ...cashier, permissions: { viewCustomers: true } })).not.toThrow();
  });

  it('sync results are filtered too', () => {
    const json = JSON.stringify({ seq: 5, parents: [], results: { k: { docs: [doc('transactions/1', { warehouseId: 'b1' }), doc('transactions/2', { warehouseId: 'b9' })] } } });
    expect(JSON.parse(filterResult(json, cashier)).results.k.docs).toHaveLength(1);
  });
});
