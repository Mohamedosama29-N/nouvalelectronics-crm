// 📦 الموظف «مالوش مخزن»: طلب قطع → التذكرة/الفاتورة متعلّقة → موافقة المخزن الرئيسي → جاهزة
import { describe, expect, it, vi } from 'vitest';
import { handleDbRequest } from '../../../server/handler.js';
import { makeAuthorizer } from '../../../server/rules.js';
import * as F from '../../firebase/turso/firestore.js';

vi.mock('../../firebase/config', () => ({ db: {} }));
// نفس الـ shim اللي التطبيق بيستخدمه على Turso
vi.mock('firebase/firestore', async () => await import('../../firebase/turso/firestore.js'));
const env = { TURSO_DATABASE_URL: 'file::memory:', TURSO_API_AUTH: 'off' };
F.__setTransport({ apiUrl: '/api/db', token: async () => null, fetch: async (_u, init) => { const out = await handleDbRequest(JSON.parse(init.body), '', env); return { ok: out.status === 200, status: out.status, text: async () => out.body }; } });
const P = await import('../partsRequest.js');
const db = {};
const tech = { id: 'u1', name: 'فني', role: 'technician', assignedWarehouseId: 'main', permissions: { requestPartsOnly: true } };
const boss = { id: 'a1', name: 'المخزن', role: 'main_warehouse_manager' };

describe('parts request for users without a warehouse', () => {
  it('mustRequestParts', () => {
    expect(P.mustRequestParts(tech)).toBe(true);
    expect(P.mustRequestParts({ ...tech, role: 'admin' })).toBe(false);
    expect(P.mustRequestParts({ ...tech, permissions: {} })).toBe(false);
  });

  it('ticket: waiting → approved → ready, part added and stock deducted', async () => {
    await F.setDoc(F.doc(db, 'inventory', 'm1'), { name: 'موتور', serialNumber: 'MT-1', warehouseId: 'main', quantity: 5, price: 300 });
    await F.setDoc(F.doc(db, 'tickets', 't1'), { ticketNumber: 'TKT-1', status: 'in_progress', spareParts: [], totalCost: 0, totalPaid: 0, history: [] });
    const [rid] = await P.createPartsRequest({ user: tech, purpose: 'ticket', ticketId: 't1', ticketNumber: 'TKT-1', parts: [{ inventoryId: 'm1', serialNumber: 'MT-1', itemName: 'موتور', price: 300, requestedQty: 2 }] });
    let t = (await F.getDoc(F.doc(db, 'tickets', 't1'))).data();
    expect(t.partsHold.status).toBe('waiting');
    const req = { id: rid, ...(await F.getDoc(F.doc(db, 'transfers', rid))).data() };
    expect(req.toWarehouseId).toBe(P.CONSUME_WAREHOUSE);
    await P.fulfillPartsRequest(req, boss);
    t = (await F.getDoc(F.doc(db, 'tickets', 't1'))).data();
    expect(t.partsHold.status).toBe('ready');
    expect(t.spareParts).toHaveLength(1);
    expect(t.spareParts[0]).toMatchObject({ id: 'm1', quantity: 2, stockDeducted: true });
    expect(t.totalCost).toBe(600);
    expect((await F.getDoc(F.doc(db, 'inventory', 'm1'))).data().quantity).toBe(3);
    expect((await F.getDoc(F.doc(db, 'transfers', rid))).data().status).toBe('received');
    // نفس الطلب مايتصرفش مرتين
    await expect(P.fulfillPartsRequest(req, boss)).rejects.toThrow();
  });

  it('ticket: rejected shows the reason', async () => {
    await F.setDoc(F.doc(db, 'tickets', 't2'), { ticketNumber: 'TKT-2', status: 'in_progress', spareParts: [], history: [] });
    const [rid] = await P.createPartsRequest({ user: tech, purpose: 'ticket', ticketId: 't2', parts: [{ inventoryId: 'm1', itemName: 'موتور', requestedQty: 1 }] });
    await P.markPartsRequestRejected({ id: rid, purpose: 'ticket', ticketId: 't2' }, 'مش متاح', boss);
    const t = (await F.getDoc(F.doc(db, 'tickets', 't2'))).data();
    expect(t.partsHold).toMatchObject({ status: 'rejected', rejectReason: 'مش متاح' });
  });

  it('invoice: held → approved → ready with reserved (no double deduction) lines', async () => {
    const cart = [{ id: 'm1', name: 'موتور', serialNumber: 'MT-1', price: 300, quantity: 1, warehouseId: 'main' }, { id: 'svc', name: 'تركيب', price: 50, quantity: 1, isService: true }];
    const { heldInvoiceId, requestIds } = await P.holdInvoiceForParts({ user: tech, cart, invoice: { customerName: 'علي', phone: '010' } });
    let h = (await F.getDoc(F.doc(db, 'heldInvoices', heldInvoiceId))).data();
    expect(h.status).toBe('waiting_parts');
    const req = { id: requestIds[0], ...(await F.getDoc(F.doc(db, 'transfers', requestIds[0]))).data() };
    await P.fulfillPartsRequest(req, boss);
    h = (await F.getDoc(F.doc(db, 'heldInvoices', heldInvoiceId))).data();
    expect(h.status).toBe('ready');
    expect(h.cart[0]).toMatchObject({ noStock: true, stockReserved: true });
    expect(h.cart[1].noStock).toBeUndefined();
    expect((await F.getDoc(F.doc(db, 'inventory', 'm1'))).data().quantity).toBe(2);
  });

  it('server blocks direct stock moves by a no-warehouse user', () => {
    const auth = makeAuthorizer(tech);
    expect(() => auth([{ path: 'inventory/m1', type: 'update', data: { quantity: 1 } }], () => ({ quantity: 2 }))).toThrow(/مالكش مخزن/);
    expect(() => makeAuthorizer(boss)([{ path: 'inventory/m1', type: 'update', data: { quantity: 1 } }], () => ({ quantity: 2 }))).not.toThrow();
  });

  it('approval belongs to the source warehouse manager (e.g. Badr)', () => {
    const req = { fromWarehouseId: 'badr', purpose: 'ticket' };
    const badrMgr = { id: 'b1', role: 'warehouse_manager', assignedWarehouseId: 'badr' };
    expect(P.canApprovePartsRequest(badrMgr, req)).toBe(true);
    expect(P.canApprovePartsRequest({ ...badrMgr, assignedWarehouseId: 'b2' }, req)).toBe(false);
    expect(P.canApprovePartsRequest({ id: 'x', role: 'sales', assignedWarehouseId: 'badr' }, req)).toBe(false);
    expect(P.canApprovePartsRequest({ id: 'x', role: 'sales', assignedWarehouseId: 'badr', permissions: { approveTransfer: true } }, req)).toBe(true);
    expect(P.canApprovePartsRequest({ id: 'a', role: 'admin' }, req)).toBe(true);
    expect(P.canApprovePartsRequest(boss, req)).toBe(false); // مسؤول الرئيسي مش مسؤول بدر
    expect(P.canApprovePartsRequest(boss, { fromWarehouseId: 'main' })).toBe(true);
    expect(P.canApprovePartsRequest({ ...badrMgr, permissions: { requestPartsOnly: true } }, req)).toBe(false);
  });

  it('requests go to the configured parts warehouse', async () => {
    const B = await import('../branch.js');
    B.setPartsSourceWarehouse('badr', 'بدر');
    expect(B.getPartsSourceName()).toBe('مخزن بدر');
    await F.setDoc(F.doc(db, 'tickets', 't9'), { ticketNumber: 'TKT-9', status: 'in_progress', spareParts: [], history: [] });
    const [rid] = await P.createPartsRequest({ user: tech, purpose: 'ticket', ticketId: 't9', parts: [{ inventoryId: 'bx', itemName: 'فرشة', requestedQty: 1 }] });
    expect((await F.getDoc(F.doc(db, 'transfers', rid))).data().fromWarehouseId).toBe('badr');
    B.setPartsSourceWarehouse(B.NO_BRANCH);
    expect(B.getPartsSourceWarehouse()).toBe('main');
  });

  it('deleting a ticket cancels its open parts requests (no orphan left in transfers)', async () => {
    await F.setDoc(F.doc(db, 'tickets', 't3'), { ticketNumber: 'TKT-3', status: 'in_progress', spareParts: [], history: [] });
    const [rid] = await P.createPartsRequest({ user: tech, purpose: 'ticket', ticketId: 't3', parts: [{ inventoryId: 'm1', itemName: 'موتور', requestedQty: 1 }] });
    await F.deleteDoc(F.doc(db, 'tickets', 't3'));
    const n = await P.cancelOpenPartsRequests({ ticketIds: ['t3'], reason: 'التذكرة اتمسحت', user: boss });
    expect(n).toBe(1);
    const tr = (await F.getDoc(F.doc(db, 'transfers', rid))).data();
    expect(tr.status).toBe('cancelled');
    expect(tr.cancelReason).toBe('التذكرة اتمسحت');
    // مرة تانية: مفيش حاجة مفتوحة
    expect(await P.cancelOpenPartsRequests({ ticketIds: ['t3'] })).toBe(0);
  });

  it('cancelling a ready held invoice returns the reserved parts to stock', async () => {
    const before = (await F.getDoc(F.doc(db, 'inventory', 'm1'))).data().quantity;
    const cart = [{ id: 'm1', name: 'موتور', serialNumber: 'MT-1', price: 300, quantity: 1, warehouseId: 'main' }];
    const { heldInvoiceId, requestIds } = await P.holdInvoiceForParts({ user: tech, cart, invoice: { customerName: 'سيد' } });
    await P.fulfillPartsRequest({ id: requestIds[0], ...(await F.getDoc(F.doc(db, 'transfers', requestIds[0]))).data() }, boss);
    expect((await F.getDoc(F.doc(db, 'inventory', 'm1'))).data().quantity).toBe(before - 1);
    const r = await P.cancelHeldInvoice({ id: heldInvoiceId }, tech);
    expect(r.returned).toBe(1);
    expect((await F.getDoc(F.doc(db, 'inventory', 'm1'))).data().quantity).toBe(before);
    expect((await F.getDoc(F.doc(db, 'heldInvoices', heldInvoiceId))).data().status).toBe('cancelled');
    await expect(P.cancelHeldInvoice({ id: heldInvoiceId }, tech)).rejects.toThrow();
  });

  it('cancelling a waiting held invoice cancels its pending request', async () => {
    const { heldInvoiceId, requestIds } = await P.holdInvoiceForParts({ user: tech, cart: [{ id: 'm1', name: 'موتور', price: 300, quantity: 1, warehouseId: 'main' }], invoice: { customerName: 'x' } });
    const r = await P.cancelHeldInvoice({ id: heldInvoiceId }, tech);
    expect(r).toMatchObject({ returned: 0, cancelled: 1 });
    expect((await F.getDoc(F.doc(db, 'transfers', requestIds[0]))).data().status).toBe('cancelled');
  });

  it('requester can cancel own pending request; ticket leaves waiting', async () => {
    await F.setDoc(F.doc(db, 'tickets', 't4'), { ticketNumber: 'TKT-4', status: 'in_progress', spareParts: [], history: [] });
    const [rid] = await P.createPartsRequest({ user: tech, purpose: 'ticket', ticketId: 't4', parts: [{ inventoryId: 'm1', itemName: 'موتور', requestedQty: 1 }] });
    const req = { id: rid, ...(await F.getDoc(F.doc(db, 'transfers', rid))).data() };
    await P.cancelMyPartsRequest(req, tech);
    expect((await F.getDoc(F.doc(db, 'tickets', 't4'))).data().partsHold.status).toBe('cancelled');
    await expect(P.fulfillPartsRequest(req, boss)).rejects.toThrow();
  });

  it('waitingAge', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(P.waitingAge('2026-12-20T11:30:00Z', now)).toMatchObject({ text: 'من 30 دقيقة', level: 'ok' });
    expect(P.waitingAge('2026-12-20T08:00:00Z', now).level).toBe('slow');
    expect(P.waitingAge('2026-12-18T09:00:00Z', now)).toMatchObject({ text: 'من 2 يوم و3 ساعة', level: 'late' });
    expect(P.waitingAge(null, now).text).toBe('-');
  });

  it('server: only the source warehouse manager can approve/reject; requester can cancel', async () => {
    const { canApprovePartsReq } = await import('../../../server/rules.js');
    const req = { purpose: 'ticket', fromWarehouseId: 'badr', status: 'pending', requestedById: 'u1', items: [] };
    const badrMgr = { id: 'b1', role: 'warehouse_manager', assignedWarehouseId: 'badr', permissions: {} };
    const other = { id: 'o1', role: 'warehouse_manager', assignedWarehouseId: 'b2', permissions: {} };
    const before = () => req;
    const upd = (data) => [{ path: 'transfers/r1', type: 'update', data }];
    expect(canApprovePartsReq(badrMgr, req)).toBe(true);
    expect(() => makeAuthorizer(other)(upd({ status: 'received' }), before)).toThrow(/مسؤول المخزن/);
    expect(() => makeAuthorizer(other)(upd({ status: 'rejected' }), before)).toThrow();
    expect(() => makeAuthorizer(badrMgr)(upd({ status: 'received' }), before)).not.toThrow();
    expect(() => makeAuthorizer(tech)(upd({ status: 'cancelled' }), before)).not.toThrow(); // صاحب الطلب
    expect(() => makeAuthorizer(other)(upd({ status: 'cancelled' }), before)).toThrow();
    expect(() => makeAuthorizer(tech)(upd({ lastReminderAt: 'x' }), before)).not.toThrow(); // تذكير
    expect(() => makeAuthorizer(tech)(upd({ items: [{ requestedQty: 99 }] }), before)).toThrow(/أصناف/);
    expect(() => makeAuthorizer(tech)([{ path: 'transfers/new1', type: 'set', data: { purpose: 'ticket', status: 'received' } }], () => null)).toThrow();
    expect(() => makeAuthorizer({ id: 'a', role: 'admin' })(upd({ status: 'received' }), before)).not.toThrow();
  });
});
