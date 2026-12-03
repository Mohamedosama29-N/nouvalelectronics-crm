// 🛡️ قواعد الصلاحيات على السيرفر. الشاشات بتخفي الأزرار، لكن هنا بنمنع فعلاً:
// محدش يقدر يعدّل صلاحياته، أو يمسح من غير صلاحية، حتى لو عدّل في المتصفح.
import { DbError, readDoc, topColl } from './dbCore.js';

// صفحات عامة من غير دخول (تقييم العميل، الحجز أونلاين)
const PUBLIC_GET = [/^publicConfig\/booking$/, /^ticketRatings\/[a-f0-9]{16,64}$/];
const RATING_FIELDS = new Set(['rated', 'ratings', 'repurchase', 'comment', 'ratedAt']);

export const isPublicGet = (path) => PUBLIC_GET.some((r) => r.test(path));

const deny = (msg) => { throw new DbError('permission-denied', msg); };
const keysOf = (w) => Object.keys(w.data || {}).map((k) => k.split('.')[0]);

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

const PRIVILEGED_EMP_FIELDS = ['role', 'permissions', 'isDisabled', 'assignedWarehouseId', 'email', 'pass', 'authUid', 'limits', 'salary', 'maintenanceCenter', 'sessionsRevokedAt'];
const SECRET_EMP_FIELDS = ['totpSecret', 'totpPending', 'totpEnabled'];
const DELETE_PERMS = {
  inventory: ['deleteInventoryItem', 'bulkDeleteInventory'],
  customers: ['deleteCustomer', 'bulkDeleteCustomers'],
  tickets: ['deleteTicket', 'bulkDeleteTickets'],
  employees: ['manageUsers', 'deleteUser', 'bulkDeleteUsers'],
  warehouses: ['manageWarehouses'],
  transactions: [],
};
const BULK_PERMS = { inventory: 'bulkDeleteInventory', customers: 'bulkDeleteCustomers', tickets: 'bulkDeleteTickets', employees: 'bulkDeleteUsers' };

/** emp = مستند الموظف الحالي من الداتا بيز (مش من المتصفح) */
export function makeAuthorizer(emp) {
  const admin = emp.role === 'admin';
  const p = emp.permissions || {};
  const can = (...keys) => admin || keys.some((k) => p[k]);
  const manageUsers = can('manageUsers', 'addUser', 'editUser', 'deleteUser', 'managePermissions', 'bulkDeleteUsers');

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
          if (own && fields.some((k) => ['role', 'permissions', 'isDisabled', 'limits'].includes(k))) deny('مش مسموح تغيّر صلاحياتك');
          if (!own && !manageUsers) deny('مش عندك صلاحية إدارة المستخدمين');
        }
        continue;
      }
      if ((coll === 'settings' && segs[1] === 'general') || coll === 'publicConfig') {
        if (!can('manageSettings', 'editInvoiceTemplate', 'manageInvoiceTemplate')) deny('مش عندك صلاحية تعديل الإعدادات');
        continue;
      }
      if (coll === 'warehouses' && !can('manageWarehouses')) deny('مش عندك صلاحية إدارة الفروع');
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
