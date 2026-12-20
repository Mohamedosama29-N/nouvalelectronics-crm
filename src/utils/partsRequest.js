// 📦 طلب قطع غيار للموظف اللي «مالوش مخزن»
//
// الموظف اللي معاه صلاحية «مالوش مخزن» (requestPartsOnly) مايقدرش يسحب قطع غيار من المخزون مباشرة.
// لما يضيف قطعة على تذكرة أو فاتورة:
//   1) بيتعمل «طلب تحويل» للمخزن الرئيسي (كوليكشن transfers، purpose = ticket | invoice)
//   2) التذكرة بتتعلّم «متوقفة على قطع الغيار» / الفاتورة بتتحفظ «معلّقة على قطع الغيار» (heldInvoices)
//   3) المخزن الرئيسي يوافق → القطعة بتتخصم من مخزنه وتتضاف على التذكرة (أو تتحجز للفاتورة)
//      والتذكرة تبان «جاهزة للمتابعة» / الفاتورة «جاهزة للتكملة»
//   4) لو اترفض → التذكرة/الفاتورة بتبان «طلب القطع اترفض» بالسبب
import { addDoc, collection, doc, getDocs, limit, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ticketMoneyPatch } from './ticketTotals';
import { getPartsSourceWarehouse } from './branch';
import { getInventoryBySerial } from './inventorySearch';

export const CONSUME_WAREHOUSE = '__consume__'; // الوجهة: القطع بتتصرف على تذكرة/فاتورة مش على مخزن
const nowIso = () => new Date().toISOString();
const by = (u) => u?.name || u?.email || '';

/** الموظف مالوش مخزن → قطع الغيار بطلب من المخزن الرئيسي بس */
export const mustRequestParts = (user) => !!user && user.role !== 'admin' && user.permissions?.requestPartsOnly === true;

/**
 * مين يوافق/يرفض طلب قطع غيار (لتذكرة أو فاتورة)؟
 * الأدمن، أو مسؤول المخزن اللي الطلب خارج منه (مثلاً مسؤول مخزن بدر لو هو مخزن الطلبات):
 * موظف مخصص على نفس المخزن، مش «مالوش مخزن»، ودوره مسؤول مخزن أو معاه صلاحية الموافقة على التحويل.
 * (مسؤول المخزن الرئيسي بيوافق على طلبات المخزن الرئيسي)
 */
export const canApprovePartsRequest = (user, req) => {
  if (!user || !req) return false;
  if (user.role === 'admin') return true;
  if (mustRequestParts(user)) return false;
  const from = req.fromWarehouseId || 'main';
  if (from === 'main' && user.role === 'main_warehouse_manager') return true;
  if ((user.assignedWarehouseId || 'main') !== from) return false;
  return ['main_warehouse_manager', 'warehouse_manager'].includes(user.role) || user.permissions?.approveTransfer === true;
};

export const PARTS_HOLD_LABELS = {
  waiting: { text: 'متوقفة على قطع الغيار', icon: '⏳', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800' },
  ready: { text: 'القطع وصلت — جاهزة للمتابعة', icon: '✅', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800' },
  rejected: { text: 'طلب القطع اترفض', icon: '❌', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800' },
  cancelled: { text: 'طلب القطع اتلغى', icon: '🚫', cls: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};
export const HELD_INVOICE_LABELS = {
  waiting_parts: { text: 'معلّقة على قطع الغيار', icon: '⏳' },
  ready: { text: 'القطع جاهزة — كمّل الفاتورة', icon: '✅' },
  rejected: { text: 'طلب القطع اترفض', icon: '❌' },
  completed: { text: 'اتكملت', icon: '🧾' },
  cancelled: { text: 'اتلغت', icon: '🚫' },
};

const normItem = (p) => ({
  inventoryId: p.inventoryId || p.id || '',
  serialNumber: p.serialNumber ?? '',
  itemName: p.itemName || p.name || '',
  price: Number(p.price) || 0,
  requestedQty: Math.max(1, Number(p.requestedQty ?? p.quantity) || 1),
  fromWarehouseId: p.fromWarehouseId || p.warehouseId || getPartsSourceWarehouse(),
  lineId: p.lineId || '',
});

/** طلب (أو أكتر — طلب لكل مخزن مصدر) للقطع دي. بيرجّع معرّفات الطلبات */
export async function createPartsRequest({ user, parts, purpose, ticketId = '', ticketNumber = '', heldInvoiceId = '', customerName = '', notes = '' }) {
  const items = parts.map(normItem).filter((i) => i.inventoryId || i.serialNumber);
  if (!items.length) return [];
  const bySource = new Map();
  items.forEach((i) => { const k = i.fromWarehouseId; bySource.set(k, [...(bySource.get(k) || []), i]); });
  const ids = [];
  const target = purpose === 'ticket' ? `تذكرة #${ticketNumber || ticketId.slice(0, 6)}` : `فاتورة معلّقة${customerName ? ` (${customerName})` : ''}`;
  for (const [from, list] of bySource) {
    const total = list.reduce((a, i) => a + i.requestedQty, 0);
    const summary = list.map((i) => `${i.itemName} × ${i.requestedQty}`).join('، ');
    const ref = await addDoc(collection(db, 'transfers'), {
      serialNumber: list[0].serialNumber,
      itemName: list.length > 1 ? `${list[0].itemName} +${list.length - 1} أصناف` : list[0].itemName,
      requestedQty: total,
      items: list.map((i) => { const rest = { ...i }; delete rest.fromWarehouseId; return rest; }),
      fromWarehouseId: from,
      toWarehouseId: CONSUME_WAREHOUSE,
      purpose, // ticket | invoice
      ...(ticketId ? { ticketId, ticketNumber } : {}),
      ...(heldInvoiceId ? { heldInvoiceId } : {}),
      targetLabel: target,
      requesterWarehouseId: user?.assignedWarehouseId || '',
      status: 'pending',
      priority: 'high',
      createdAt: serverTimestamp(),
      requestedBy: by(user),
      requestedById: user?.id || '',
      notes: notes || `قطع غيار لـ${target} — الموظف مالوش مخزن`,
      log: [{ action: 'إنشاء طلب قطع غيار', timestamp: nowIso(), by: by(user), details: `${summary} لـ${target}` }],
    });
    ids.push(ref.id);
    // 🔔 مسؤول المخزن يعرف إن فيه طلب مستنيه (من غير ما يفتح الشاشة)
    notifyPartsApprovers({ fromWarehouseId: from, items: list, targetLabel: target }, by(user), `📦 طلب قطع غيار جديد — ${target}`).catch(() => {});
  }
  // التذكرة/الفاتورة بتتعلّم «متوقفة»
  if (purpose === 'ticket' && ticketId) {
    await runTransaction(db, async (tx) => {
      const tRef = doc(db, 'tickets', ticketId);
      const s = await tx.get(tRef);
      if (!s.exists()) return;
      const cur = s.data();
      const prev = cur.partsHold || {};
      const waitingIds = [...new Set([...(prev.status === 'waiting' ? prev.waitingIds || [] : []), ...ids])];
      tx.update(tRef, {
        partsHold: { status: 'waiting', waitingIds, transferIds: [...new Set([...(prev.transferIds || []), ...ids])], since: prev.status === 'waiting' ? prev.since || nowIso() : nowIso(), by: by(user) },
        history: [...(cur.history || []), { action: `طلب قطع غيار من المخزن: ${items.map((i) => `${i.itemName} × ${i.requestedQty}`).join('، ')} — التذكرة متوقفة على القطع`, timestamp: nowIso(), by: by(user) }],
        updatedAt: serverTimestamp(),
      });
    });
  }
  if (purpose === 'invoice' && heldInvoiceId) {
    await runTransaction(db, async (tx) => {
      const hRef = doc(db, 'heldInvoices', heldInvoiceId);
      const s = await tx.get(hRef);
      if (!s.exists()) return;
      const cur = s.data();
      tx.update(hRef, { status: 'waiting_parts', waitingIds: [...new Set([...(cur.waitingIds || []), ...ids])], transferIds: [...new Set([...(cur.transferIds || []), ...ids])], updatedAt: serverTimestamp() });
    });
  }
  return ids;
}

async function findStockRef(item, fromWarehouseId) {
  if (item.inventoryId) {
    return doc(db, 'inventory', item.inventoryId);
  }
  const snap = await getInventoryBySerial(item.serialNumber, [['warehouseId', '==', fromWarehouseId]]);
  const alive = snap.docs.filter((d) => d.data().isDeleted !== true).sort((a, b) => (Number(b.data().quantity) || 0) - (Number(a.data().quantity) || 0));
  return alive[0]?.ref || null;
}

/**
 * موافقة المخزن الرئيسي على طلب قطع لتذكرة/فاتورة: في transaction واحدة
 * بيخصم من المخزن المصدر + بيضيف القطع على التذكرة (أو بيحجزها للفاتورة) + بيقفل الطلب.
 */
export async function fulfillPartsRequest(req, approver) {
  const items = (Array.isArray(req.items) && req.items.length ? req.items : [{ serialNumber: req.serialNumber, itemName: req.itemName, requestedQty: req.requestedQty, price: 0 }]).map(normItem);
  const refs = [];
  for (const it of items) {
    const r = await findStockRef(it, req.fromWarehouseId);
    if (!r) throw new Error(`«${it.itemName}» مش موجودة في المخزن المرسل`);
    refs.push(r);
  }
  return runTransaction(db, async (tx) => {
    const tRef = doc(db, 'transfers', req.id);
    const tSnap = await tx.get(tRef);
    if (!tSnap.exists()) throw new Error('الطلب مش موجود');
    const cur = tSnap.data();
    if (cur.status !== 'pending' && cur.status !== 'approved') throw new Error('الطلب ده اتعمل عليه إجراء قبل كده');
    const invSnaps = await Promise.all(refs.map((r) => tx.get(r)));
    const need = new Map();
    items.forEach((it, i) => { const k = refs[i].path; need.set(k, (need.get(k) || 0) + it.requestedQty); });
    invSnaps.forEach((s, i) => {
      if (!s.exists() || s.data().isDeleted) throw new Error(`«${items[i].itemName}» مش موجودة في المخزن المرسل`);
      const have = Number(s.data().quantity) || 0;
      if (have < need.get(refs[i].path)) throw new Error(`الكمية مش كفاية من «${items[i].itemName}»: المتاح ${have}، المطلوب ${need.get(refs[i].path)}`);
    });
    // قراءة التذكرة/الفاتورة قبل أي كتابة (قواعد الـ transaction)
    let targetRef = null; let target = null;
    if (cur.purpose === 'ticket' && cur.ticketId) { targetRef = doc(db, 'tickets', cur.ticketId); const s = await tx.get(targetRef); target = s.exists() ? s.data() : null; }
    if (cur.purpose === 'invoice' && cur.heldInvoiceId) { targetRef = doc(db, 'heldInvoices', cur.heldInvoiceId); const s = await tx.get(targetRef); target = s.exists() ? s.data() : null; }
    if (!target) throw new Error(cur.purpose === 'ticket' ? 'التذكرة المرتبطة بالطلب مش موجودة' : 'الفاتورة المعلّقة مش موجودة');

    // الخصم من المخزن المصدر
    const done = new Set();
    invSnaps.forEach((s, i) => {
      const k = refs[i].path;
      if (done.has(k)) return;
      done.add(k);
      tx.update(refs[i], { quantity: (Number(s.data().quantity) || 0) - need.get(k), updatedAt: serverTimestamp() });
    });

    const at = nowIso();
    const approverName = by(approver);
    if (cur.purpose === 'ticket') {
      const added = items.map((it, i) => ({
        id: invSnaps[i].id,
        serialNumber: it.serialNumber || invSnaps[i].data().serialNumber || '',
        name: it.itemName || invSnaps[i].data().name || '',
        quantity: it.requestedQty,
        price: Number(it.price) || Number(invSnaps[i].data().price) || 0,
        ...(invSnaps[i].data().cost !== undefined ? { cost: invSnaps[i].data().cost } : {}),
        stockDeducted: true,
        fromWarehouse: req.fromWarehouseId,
        source: 'partsRequest',
        transferId: req.id,
        addedAt: at,
        addedBy: approverName,
      }));
      const spareParts = [...(target.spareParts || []), ...added];
      const totalCost = (Number(target.totalCost) || 0) + added.reduce((a, p) => a + p.price * p.quantity, 0);
      const moneyPatch = ticketMoneyPatch({ ...target, spareParts, totalCost });
      const hold = target.partsHold || {};
      const waitingIds = (hold.waitingIds || []).filter((x) => x !== req.id);
      tx.update(targetRef, {
        spareParts, totalCost, ...moneyPatch,
        partsHold: { ...hold, waitingIds, status: waitingIds.length ? 'waiting' : 'ready', readyAt: waitingIds.length ? hold.readyAt || null : at },
        history: [...(target.history || []), { action: `المخزن وافق على طلب القطع: ${added.map((p) => `${p.name} × ${p.quantity}`).join('، ')}${waitingIds.length ? ' — لسه فيه طلبات مستنية' : ' — التذكرة جاهزة للمتابعة'}`, timestamp: at, by: approverName }],
        updatedAt: serverTimestamp(),
      });
    } else {
      // الفاتورة: سطور القطع دي بقت محجوزة ومتخصمة (noStock) — مش هتتخصم تاني لما الفاتورة تتكمل
      const cart = (target.cart || []).map((line) => {
        const hit = items.findIndex((it, i) => (it.lineId && it.lineId === line.lineId) || (!it.lineId && (line.id === invSnaps[i].id || (line.inventoryId && line.inventoryId === invSnaps[i].id))));
        if (hit === -1 || line.stockReserved) return line;
        return { ...line, inventoryId: invSnaps[hit].id, noStock: true, stockReserved: true, reservedFrom: req.fromWarehouseId, transferId: req.id };
      });
      const waitingIds = (target.waitingIds || []).filter((x) => x !== req.id);
      tx.update(targetRef, { cart, waitingIds, status: waitingIds.length ? 'waiting_parts' : 'ready', ...(waitingIds.length ? {} : { readyAt: at }), updatedAt: serverTimestamp() });
    }

    tx.update(tRef, {
      status: 'received',
      processedAt: serverTimestamp(), processedBy: approverName, processedById: approver?.id || '',
      receivedAt: serverTimestamp(), receivedBy: approverName,
      log: [...(cur.log || []), { action: 'تمت الموافقة وصرف القطع', timestamp: at, by: approverName, details: `اتخصمت من ${req.fromWarehouseId} واتصرفت على ${cur.targetLabel || ''}` }],
    });
    return { ok: true };
  });
}

/** الرفض: الطلب بيترفض والتذكرة/الفاتورة بتبان «طلب القطع اترفض» بالسبب */
export async function markPartsRequestRejected(req, reason, user) {
  if (req.purpose === 'ticket' && req.ticketId) {
    await runTransaction(db, async (tx) => {
      const r = doc(db, 'tickets', req.ticketId);
      const s = await tx.get(r);
      if (!s.exists()) return;
      const cur = s.data();
      const hold = cur.partsHold || {};
      const waitingIds = (hold.waitingIds || []).filter((x) => x !== req.id);
      tx.update(r, {
        partsHold: { ...hold, waitingIds, status: 'rejected', rejectReason: reason, rejectedAt: nowIso() },
        history: [...(cur.history || []), { action: `طلب القطع اترفض: ${reason}`, timestamp: nowIso(), by: by(user) }],
        updatedAt: serverTimestamp(),
      });
    });
  }
  if (req.purpose === 'invoice' && req.heldInvoiceId) {
    await runTransaction(db, async (tx) => {
      const r = doc(db, 'heldInvoices', req.heldInvoiceId);
      const s = await tx.get(r);
      if (!s.exists()) return;
      const cur = s.data();
      tx.update(r, { status: 'rejected', rejectReason: reason, waitingIds: (cur.waitingIds || []).filter((x) => x !== req.id), updatedAt: serverTimestamp() });
    });
  }
}

/** الفاتورة تتعلّق على قطع الغيار: بتتحفظ بكل بياناتها وبيتعمل طلب القطع */
export async function holdInvoiceForParts({ user, cart, invoice, warehouseId }) {
  const lines = cart.map((l, i) => ({ ...l, lineId: l.lineId || `l${Date.now()}-${i}` }));
  const stockLines = lines.filter((l) => !l.isService && !l.noStock && l.id);
  const ref = await addDoc(collection(db, 'heldInvoices'), {
    status: 'waiting_parts',
    cart: lines,
    invoice: { ...invoice, taxRate: invoice.taxRate ?? null },
    warehouseId: warehouseId || '',
    customerName: invoice.customerName || '',
    phone: invoice.phone || '',
    createdAt: serverTimestamp(), createdBy: by(user), createdById: user?.id || '',
    waitingIds: [], transferIds: [],
  });
  const ids = await createPartsRequest({
    user, purpose: 'invoice', heldInvoiceId: ref.id, customerName: invoice.customerName || '',
    parts: stockLines.map((l) => ({ inventoryId: l.id, serialNumber: l.serialNumber, itemName: l.name, price: l.price, requestedQty: l.quantity, fromWarehouseId: l.warehouseId || getPartsSourceWarehouse(), lineId: l.lineId })),
  });
  return { heldInvoiceId: ref.id, requestIds: ids };
}

const OPEN_REQUEST = new Set(['pending', 'approved']);

/**
 * 🧹 إلغاء طلبات القطع المفتوحة لتذكرة اتمسحت أو فاتورة معلّقة اتلغت — عشان ماتفضلش
 * معلّقة في التحويلات المخزنية ومسؤول المخزن يوافق على حاجة مالهاش صاحب (ويخصم قطع على الفاضي).
 * بيرجّع عدد الطلبات اللي اتلغت.
 */
export async function cancelOpenPartsRequests({ ticketIds = [], heldInvoiceId = '', reason = '', user = null }) {
  const snaps = [];
  for (const id of ticketIds.filter(Boolean)) snaps.push(await getDocs(query(collection(db, 'transfers'), where('ticketId', '==', id), limit(50))));
  if (heldInvoiceId) snaps.push(await getDocs(query(collection(db, 'transfers'), where('heldInvoiceId', '==', heldInvoiceId), limit(50))));
  let n = 0;
  for (const s of snaps) {
    for (const d of s.docs) {
      if (!OPEN_REQUEST.has(d.data().status)) continue;
      // transaction: لو مسؤول المخزن وافق في نفس اللحظة، الموافقة تكسب والإلغاء مايبوظش حالة الطلب
      const did = await runTransaction(db, async (tx) => {
        const cur = await tx.get(d.ref);
        if (!cur.exists() || !OPEN_REQUEST.has(cur.data().status)) return false;
        tx.update(d.ref, {
          status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: by(user), cancelReason: reason,
          log: [...(cur.data().log || []), { action: 'اتلغى تلقائي', timestamp: nowIso(), by: by(user) || 'النظام', details: reason }],
        });
        return true;
      });
      if (did) n += 1;
    }
  }
  return n;
}

/**
 * إلغاء فاتورة معلّقة: لو القطع كانت اتصرفت واتحجزت لها (الحالة «جاهزة») بترجع لمخزنها،
 * وأي طلب قطع لسه مفتوح ليها بيتلغي. (قبل كده الإلغاء كان بيسيب القطع متخصمة على الفاضي)
 */
export async function cancelHeldInvoice(held, user) {
  const res = await runTransaction(db, async (tx) => {
    const hRef = doc(db, 'heldInvoices', held.id);
    const s = await tx.get(hRef);
    if (!s.exists()) throw new Error('الفاتورة المعلّقة مش موجودة');
    const cur = s.data();
    if (cur.status === 'completed' || cur.status === 'cancelled') throw new Error('الفاتورة دي اتقفلت قبل كده');
    const back = new Map();
    (cur.cart || []).forEach((l) => { if (l.stockReserved && l.inventoryId) back.set(l.inventoryId, (back.get(l.inventoryId) || 0) + (Number(l.quantity) || 1)); });
    const refs = [...back.keys()].map((id) => doc(db, 'inventory', id));
    const inv = await Promise.all(refs.map((r) => tx.get(r)));
    inv.forEach((iv, i) => { if (iv.exists()) tx.update(refs[i], { quantity: (Number(iv.data().quantity) || 0) + back.get(refs[i].id), updatedAt: serverTimestamp() }); });
    tx.update(hRef, { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: by(user) });
    return [...back.values()].reduce((a, q) => a + q, 0);
  });
  const cancelled = await cancelOpenPartsRequests({ heldInvoiceId: held.id, reason: 'الفاتورة المعلّقة اتلغت', user });
  return { returned: res, cancelled };
}

/** 🔔 تذكير/إشعار لمسؤولي المخزن اللي الطلب خارج منه (جرس الهيدر) */
export async function notifyPartsApprovers(req, from, title) {
  const { notify } = await import('./notifications');
  const wh = req.fromWarehouseId || 'main';
  const snap = await getDocs(query(collection(db, 'employees'), where('assignedWarehouseId', '==', wh), limit(50)));
  const targets = snap.docs.filter((d) => {
    const e = { id: d.id, ...d.data() };
    return !e.isDisabled && e.role !== 'admin' && canApprovePartsRequest(e, req);
  });
  const body = `${(req.items || []).map((i) => `${i.itemName} × ${i.requestedQty}`).join('، ') || req.itemName || ''} — ${req.targetLabel || ''}`;
  await Promise.all(targets.map((d) => notify({ toUserId: d.id, title, body, view: 'transfers', from })));
  if (wh === 'main' || !targets.length) await notify({ toRole: wh === 'main' ? 'main_warehouse_manager' : 'admin', title, body, view: 'transfers', from });
  return targets.length;
}

/** 🔔 إشعار للموظف اللي طلب القطع (اتوافق/اترفض/اتلغى) */
export async function notifyPartsRequester(req, title, body = '', from = '') {
  if (!req?.requestedById) return;
  const { notify } = await import('./notifications');
  await notify({ toUserId: req.requestedById, title, body, view: req.purpose === 'ticket' ? 'tickets' : 'transactions', from });
}

/** الموظف يلغي طلبه بنفسه (لسه ما اتوافقش عليه) — والتذكرة/الفاتورة ترجع من «متوقفة» */
export async function cancelMyPartsRequest(req, user, reason = 'الموظف لغى الطلب') {
  const ok = await runTransaction(db, async (tx) => {
    const r = doc(db, 'transfers', req.id);
    const s = await tx.get(r);
    if (!s.exists() || !OPEN_REQUEST.has(s.data().status)) return false;
    tx.update(r, { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: by(user), cancelReason: reason,
      log: [...(s.data().log || []), { action: 'الطلب اتلغى', timestamp: nowIso(), by: by(user), details: reason }] });
    return true;
  });
  if (!ok) throw new Error('الطلب ده اتعمل عليه إجراء قبل كده');
  if (req.purpose === 'ticket' && req.ticketId) {
    await runTransaction(db, async (tx) => {
      const r = doc(db, 'tickets', req.ticketId);
      const s = await tx.get(r);
      if (!s.exists()) return;
      const cur = s.data();
      const hold = cur.partsHold || {};
      const waitingIds = (hold.waitingIds || []).filter((x) => x !== req.id);
      tx.update(r, {
        partsHold: waitingIds.length ? { ...hold, waitingIds } : { ...hold, waitingIds, status: hold.status === 'waiting' ? 'cancelled' : hold.status },
        history: [...(cur.history || []), { action: `طلب القطع اتلغى: ${reason}`, timestamp: nowIso(), by: by(user) }],
        updatedAt: serverTimestamp(),
      });
    });
  }
  if (req.purpose === 'invoice' && req.heldInvoiceId) {
    await runTransaction(db, async (tx) => {
      const r = doc(db, 'heldInvoices', req.heldInvoiceId);
      const s = await tx.get(r);
      if (!s.exists()) return;
      const cur = s.data();
      const waitingIds = (cur.waitingIds || []).filter((x) => x !== req.id);
      tx.update(r, { waitingIds, ...(waitingIds.length || cur.status !== 'waiting_parts' ? {} : { status: 'rejected', rejectReason: reason }), updatedAt: serverTimestamp() });
    });
  }
}

/** ⏱️ «بقاله قد إيه» — نص قصير + مستوى التأخير (للتلوين) */
export function waitingAge(createdAt, now = Date.now()) {
  const t = createdAt?.toMillis?.() ?? (createdAt?.seconds ? createdAt.seconds * 1000 : (createdAt ? new Date(createdAt).getTime() : NaN));
  if (!Number.isFinite(t)) return { text: '-', level: 'ok', ms: 0 };
  const ms = Math.max(0, now - t);
  const min = Math.floor(ms / 60000);
  const text = min < 1 ? 'لسه حالاً' : min < 60 ? `من ${min} دقيقة` : min < 1440 ? `من ${Math.floor(min / 60)} ساعة${min % 60 ? ` و${min % 60} د` : ''}` : `من ${Math.floor(min / 1440)} يوم${Math.floor((min % 1440) / 60) ? ` و${Math.floor((min % 1440) / 60)} ساعة` : ''}`;
  return { text, ms, level: min >= 1440 ? 'late' : min >= 120 ? 'slow' : 'ok' };
}
