// @ts-check
// 🛡️ قواعد الصلاحيات على السيرفر. الشاشات بتخفي الأزرار، لكن هنا بنمنع فعلاً:
// محدش يقدر يعدّل صلاحياته، أو يمسح من غير صلاحية، حتى لو عدّل في المتصفح.
import { DbError, readDoc, topColl } from './dbCore.js';
import { canApprovePartsRequest, mustRequestParts } from '../src/utils/partsRules.js';

// صفحات عامة من غير دخول (تقييم العميل، الحجز أونلاين)
// 🛠️ ticketTracking/<token>: صفحة «تابع تذكرتك» للعميل — كانت مرفوضة على Turso (اللينك اللي بيتبعت للعميل مكانش بيفتح خالص).
// المستند ده فيه الحالة بس (من غير تليفون/عنوان/ملاحظات) والتوكن عشوائي طويل.
const PUBLIC_GET = [/^publicConfig\/booking$/, /^ticketRatings\/[a-f0-9]{16,64}$/, /^ticketTracking\/[A-Za-z0-9_-]{16,64}$/];
const RATING_FIELDS = new Set(['rated', 'ratings', 'repurchase', 'comment', 'ratedAt']);

export const isPublicGet = (path) => PUBLIC_GET.some((r) => r.test(path));

const deny = (msg) => { throw new DbError('permission-denied', msg); };
const keysOf = (w) => Object.keys(w.data || {}).map((k) => k.split('.')[0]);

/**
 * 📦 «مالوش مخزن» بيشيل قطعة من تذكرته (اتصرفت له بعد موافقة المخزن): القطعة بترجع لنفس الصنف في المخزن.
 * ده التحريك الوحيد المسموح له: زيادة كمية بس، بنفس كمية قطعة متخصمة كانت على تذكرة، والتذكرة نفسها
 * بتتحدّث في نفس العملية والقطعة دي اتشالت منها. (قبل كده كان بيترفض: «فشل حذف قطعة الغيار: مالكش مخزن»)
 */
export function isTicketPartReturn(w, writes, before) {
  if (w.type === 'delete' || (w.type === 'set' && !w.merge)) return false;
  if (keysOf(w).some((k) => !['quantity', 'updatedAt'].includes(k))) return false;
  const invId = w.path.split('/')[1];
  const cur = before(w.path);
  const delta = (Number(w.data?.quantity) || 0) - (Number(cur?.quantity) || 0);
  if (!cur || !(delta > 0)) return false;
  return writes.some((t) => {
    if (!t.path.startsWith('tickets/') || t.path.split('/').length !== 2 || t.type === 'delete') return false;
    const old = before(t.path)?.spareParts;
    const now = t.data?.spareParts;
    if (!Array.isArray(old) || !Array.isArray(now)) return false;
    const deducted = (list) => list.filter((p) => p && p.id === invId && p.stockDeducted).reduce((n, p) => n + (Number(p.quantity) || 1), 0);
    return deducted(old) - deducted(now) === delta;
  });
}

/** كتابات صفحات العملاء (من غير دخول) */
export function authorizePublic(writes, before) {
  if (writes.length !== 1) deny('غير مسموح');
  const w = writes[0];
  const segs = w.path.split('/');
  if (segs.length === 2 && segs[0] === 'serviceRequests' && w.type === 'set' && !w.merge) {
    if (before(w.path)) deny('غير مسموح');
    if (JSON.stringify(w.data || {}).length > 8000) deny('الطلب كبير جداً');
    return;
  }
  if (segs.length === 2 && segs[0] === 'ticketRatings' && w.type === 'update' && /^[a-f0-9]{16,64}$/.test(segs[1])) {
    const cur = before(w.path);
    if (!cur || cur.rated === true) deny('رابط التقييم مش صالح أو اتقيّم قبل كده');
    if (keysOf(w).some((k) => !RATING_FIELDS.has(k))) deny('غير مسموح');
    return;
  }
  throw new DbError('unauthenticated', 'لازم تسجيل الدخول');
}

const PRIVILEGED_EMP_FIELDS = ['role', 'permissions', 'isDisabled', 'assignedWarehouseId', 'email', 'pass', 'authUid', 'limits', 'salary', 'maintenanceCenter', 'sessionsRevokedAt', 'permsVersion'];
const SECRET_EMP_FIELDS = ['totpSecret', 'totpPending', 'totpEnabled'];
const DELETE_PERMS = {
  inventory: ['deleteInventoryItem', 'bulkDeleteInventory'],
  customers: ['deleteCustomer', 'bulkDeleteCustomers'],
  tickets: ['deleteTicket', 'bulkDeleteTickets'],
  employees: ['manageUsers', 'deleteUser', 'bulkDeleteUsers'],
  warehouses: ['manageWarehouses'],
  transactions: [],
};
const LOCKED_TX_FIELDS = ['finalTotal', 'total', 'subtotal', 'items', 'discount', 'discountAmount', 'taxAmount', 'type', 'timestamp', 'invoiceNumber', 'warehouseId', 'operator', 'installAmount', 'servicesAmount'];
const BULK_PERMS = { inventory: 'bulkDeleteInventory', customers: 'bulkDeleteCustomers', tickets: 'bulkDeleteTickets', employees: 'bulkDeleteUsers' };

// 📦 طلبات قطع الغيار (purpose = ticket | invoice): مين يوافق/يرفض/يلغي — نفس canApprovePartsRequest في src/utils/partsRequest.js
const isPartsReq = (d) => d && (d.purpose === 'ticket' || d.purpose === 'invoice');
// نفس القاعدة اللي الشاشة بتستخدمها (ملف مشترك)
export const canApprovePartsReq = canApprovePartsRequest;
const PARTS_REQ_LOCKED = ['items', 'fromWarehouseId', 'requestedQty', 'purpose', 'ticketId', 'heldInvoiceId', 'toWarehouseId', 'requestedById', 'serialNumber'];

/** emp = مستند الموظف الحالي من الداتا بيز (مش من المتصفح) */
export function makeAuthorizer(emp) {
  const admin = emp.role === 'admin';
  const p = emp.permissions || {};
  const can = (...keys) => admin || keys.some((k) => p[k]);
  const manageUsers = can('manageUsers', 'addUser', 'editUser', 'deleteUser', 'managePermissions', 'bulkDeleteUsers');
  // 🔐 صلاحيات الأفعال: بتتقفل على السيرفر لو الأدمن قفلها صراحة بعد مراجعة صلاحيات الموظف (permsVersion ≥ 2)
  // (نفس قاعدة canDo في src/utils/permissions.js)
  const reviewed = (Number(emp.permsVersion) || 0) >= 2;
  const blocked = (k) => !admin && reviewed && p[k] === false;

  return (writes, before) => {
    const deletes = {};
    for (const w of writes) {
      const coll = topColl(w.path);
      const segs = w.path.split('/');
      if (w.type === 'delete') deletes[coll] = (deletes[coll] || 0) + 1;

      if (coll === 'employees' && segs.length === 2) {
        const fields = w.type === 'delete' ? [] : keysOf(w);
        if (fields.some((k) => SECRET_EMP_FIELDS.includes(k))) deny('الحقول دي بتتغير من شاشة التحقق بخطوتين بس');
        const cur = before(w.path);
        const own = segs[1] === emp.id;
        const touchesPriv = w.type === 'delete' || (w.type === 'set' && !w.merge) || fields.some((k) => PRIVILEGED_EMP_FIELDS.includes(k));
        if (!admin) {
          // محدش غير الأدمن يعمل أدمن أو يعدّل حساب أدمن
          if (cur?.role === 'admin' && !own) deny('مسموح للأدمن بس');
          if (w.data?.role === 'admin') deny('مسموح للأدمن بس');
          if (own && touchesPriv && !manageUsers) deny('مش مسموح تغيّر صلاحياتك');
          if (own && fields.some((k) => ['role', 'permissions', 'isDisabled', 'limits', 'permsVersion'].includes(k))) deny('مش مسموح تغيّر صلاحياتك');
          if (!own && !manageUsers) deny('مش عندك صلاحية إدارة المستخدمين');
        }
        continue;
      }
      if ((coll === 'settings' && segs[1] === 'general') || coll === 'publicConfig') {
        if (!can('manageSettings', 'editInvoiceTemplate', 'manageInvoiceTemplate')) deny('مش عندك صلاحية تعديل الإعدادات');
        continue;
      }
      if (coll === 'warehouses' && !can('manageWarehouses')) deny('مش عندك صلاحية إدارة الفروع');
      const isCreate = segs.length === 2 && w.type !== 'delete' && !before(w.path);
      // 📦 الموظف «مالوش مخزن»: مايقدرش يحرّك المخزون بنفسه (لا بيع ولا صرف على تذكرة) — لازم طلب من المخزن الرئيسي
      // (و«بدون فرع» نفس الحكم حتى لو معاه «يشوف المخزن الرئيسي» — دي عرض بس)
      if (coll === 'inventory' && !admin && mustRequestParts(emp) && !isTicketPartReturn(w, writes, before)) deny('مالكش مخزن — اعمل طلب تحويل للقطع');
      // 🛡️ الفاتورة بعد ما تتعمل: غير الأدمن يقدر يسجّل دفعات عليها بس — مش يغيّر إجماليها أو أصنافها
      // (قبل كده أي موظف مسجّل دخول يقدر يعدّل finalTotal لفاتورة من المتصفح والتقارير تتغير)
      if (coll === 'transactions' && segs.length === 2 && !admin && !isCreate && w.type !== 'delete') {
        if (w.type === 'set' && !w.merge) deny('مش مسموح تعديل فاتورة متسجلة');
        if (keysOf(w).some((k) => LOCKED_TX_FIELDS.includes(k))) deny('مش مسموح تعديل إجمالي أو أصناف فاتورة متسجلة');
      }
      // 🛡️ طلبات قطع الغيار: الموافقة/الرفض لمسؤول المخزن اللي الطلب خارج منه (أو الأدمن) بس — على السيرفر،
      // مش بس إخفاء زرار في الشاشة. الإلغاء: صاحب الطلب أو المسؤول أو اللي بيمسح التذاكر.
      if (coll === 'transfers' && segs.length === 2 && !admin) {
        const cur = before(w.path);
        if (isCreate && isPartsReq(w.data) && (w.data.status || 'pending') !== 'pending') deny('طلب القطع لازم يبدأ «قيد الانتظار»');
        if (!isCreate && isPartsReq(cur)) {
          if (w.type === 'delete' || (w.type === 'set' && !w.merge)) deny('مش مسموح تمسح أو تستبدل طلب قطع غيار');
          const keys = keysOf(w);
          if (keys.some((k) => PARTS_REQ_LOCKED.includes(k))) deny('مش مسموح تغيّر أصناف أو مصدر طلب القطع');
          const next = w.data?.status;
          if (next !== undefined && next !== cur.status) {
            if (next === 'cancelled') {
              const mayCancel = cur.requestedById === emp.id || canApprovePartsReq(emp, cur) || can('deleteTicket', 'bulkDeleteTickets');
              if (!mayCancel) deny('مش مسموح تلغي طلب قطع غيار مش بتاعك');
            } else if (!canApprovePartsReq(emp, cur)) {
              deny('الموافقة على طلبات القطع لمسؤول المخزن اللي الطلب خارج منه بس');
            }
          }
        }
      }
      if (isCreate && coll === 'transactions' && (!w.data?.type || w.data.type === 'sell') && blocked('makeSale')) deny('مش عندك صلاحية إجراء بيع');
      if (isCreate && coll === 'tickets' && blocked('addTicket')) deny('مش عندك صلاحية إضافة تذكرة');
      if (w.type === 'delete' && coll in DELETE_PERMS && !can(...DELETE_PERMS[coll])) deny('مش عندك صلاحية الحذف');
    }
    for (const [coll, n] of Object.entries(deletes)) {
      if (n > 25 && BULK_PERMS[coll] && !can(BULK_PERMS[coll])) deny('مش عندك صلاحية الحذف المجمع');
    }
  };
}

// كاش لمستند الموظف (دقيقة): الموقوف يتقفل خلال دقيقة، والصلاحيات الجديدة تتطبق خلال دقيقة
const empCache = new Map();
export async function loadEmployee(conn, id) {
  const hit = empCache.get(id);
  if (hit && Date.now() - hit.at < 60000) return hit.emp;
  const d = await readDoc(conn, `employees/${id}`);
  const emp = d ? { id, ...d } : null;
  empCache.set(id, { emp, at: Date.now() });
  if (empCache.size > 500) empCache.delete(empCache.keys().next().value);
  return emp;
}
export const forgetEmployee = (id) => (id === '*' ? empCache.clear() : empCache.delete(id));
