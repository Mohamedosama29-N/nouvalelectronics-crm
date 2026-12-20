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
});
