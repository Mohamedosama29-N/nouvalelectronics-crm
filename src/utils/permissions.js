// @ts-check
import { ROLE_DEFAULT_PERMISSIONS } from '../constants/roles';
import { showError } from './alerts';
// 🔑 (57) صلاحيات أدق: صلاحيات "مسموح افتراضيًا" بتتقفل بس لو الأدمن شالها، وحدود رقمية/زمنية لكل موظف
export const OPT_OUT = new Set(['exportData', 'editClosedTickets']);

export function hasPerm(user, key) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const v = user.permissions?.[key];
  return OPT_OUT.has(key) ? v !== false : !!v;
}

export const canSeeCost = (user) => !!user && (user.role === 'admin' || user.role === 'main_warehouse_manager' || !!user.permissions?.viewCostPrices);

// حد الخصم بالنسبة المئوية (فاضي = مفيش حد)
export function discountCheck(user, subtotal, discountAmount) {
  const max = Number(user?.limits?.maxDiscountPercent);
  if (!user || user.role === 'admin' || !(max >= 0) || user?.limits?.maxDiscountPercent === '' || user?.limits?.maxDiscountPercent === undefined || user?.limits?.maxDiscountPercent === null) return { ok: true, max: null };
  const pct = subtotal > 0 ? (Number(discountAmount) / subtotal) * 100 : 0;
  return { ok: pct <= max + 1e-9, max, pct: Math.round(pct * 10) / 10 };
}

// مواعيد الدخول المسموحة "HH:MM" (لو from > to يبقى وردية بالليل بتعدّي نص الليل)
export function workHoursCheck(user, now = new Date()) {
  const from = user?.limits?.workFrom; const to = user?.limits?.workTo;
  if (!user || user.role === 'admin' || !from || !to) return { ok: true };
  const m = (s) => { const [h, mm] = String(s).split(':').map(Number); return h * 60 + (mm || 0); };
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = m(from); const b = m(to);
  const ok = a <= b ? cur >= a && cur <= b : cur >= a || cur <= b;
  return { ok, from, to };
}

// حارس التصدير: App بيضبطه حسب المستخدم الحالي، ودوال التصدير بتسأله قبل أي ملف
let exportGuard = null;
export const setExportGuard = (fn) => { exportGuard = fn; };
export const exportAllowed = () => (exportGuard ? exportGuard() : true);

// ==========================================================================
// 🔐 صلاحيات الأفعال (إضافة/تعديل/طباعة/تعيين...)
// كانت 32 صلاحية ظاهرة في شاشة الصلاحيات بس محدش بيشيّكها — الأدمن يشيلها والموظف يفضل يعملها عادي.
// القاعدة دلوقتي:
//   - true صريحة → مسموح | false صريحة → ممنوع
//   - مش متسجلة للموظف → افتراضي دوره، ولو الدور ملوش رأي → مسموح (محدش يتقفل عليه شغل كان شغال)
//   - توافق مع البيانات القديمة: الموظف اللي صلاحياته متحفظتش من بعد التحديث (permsVersion < 2)
//     والـ false عنده جاية من قالب الدور وقت إنشائه، بس الأدمن فتحله الشاشة الأم (مثلاً viewPOS)
//     → بنعتبرها مسموحة لحد ما الأدمن يراجع صلاحياته ويحفظ. شاشة الصلاحيات بتنبّه على الحالات دي.
// ==========================================================================

export const PERMS_VERSION = 2;

// الفعل → صلاحية الشاشة الأم
export const ACTION_PARENT = {
  addInventoryItem: 'viewInventory', editInventoryItem: 'viewInventory', importInventoryCSV: 'viewInventory', bulkUpdatePrices: 'viewInventory',
  makeSale: 'viewPOS', makeReturn: 'viewReturns', viewTransactions: 'viewReports', printInvoice: 'viewInvoices',
  addCustomer: 'viewCustomers', importCustomersCSV: 'viewCustomers', viewCustomerHistory: 'viewCustomers',
  addTicket: 'manageTickets', addSpareParts: 'manageTickets', changeTicketStatus: 'manageTickets',
  assignTechnician: 'manageTickets', assignMaintenanceCenter: 'manageTickets', assignCallCenter: 'manageTickets',
  exportReports: 'viewReports', exportPDF: 'viewReports', printReports: 'viewReports',
  manageReturns: 'viewReturns', manageReturnsWarehouse: 'viewReturnsWarehouse',
  viewUserActivity: 'viewUsers', viewLoginHistory: 'viewUsers', assignUsersToWarehouse: 'manageUsers',
  viewWarehouses: null, backupData: 'viewSettings', restoreData: 'viewSettings', manageTags: 'viewSettings',
  manageAPIKeys: 'viewSettings', manageIntegrations: 'viewSettings', scheduleReports: 'viewReports',
};

export function canDo(user, key) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const v = user.permissions?.[key];
  if (v === true) return true;
  if (v === false) {
    if ((Number(user.permsVersion) || 0) >= PERMS_VERSION) return false;
    const parent = ACTION_PARENT[key];
    return !!(parent && user.permissions?.[parent] === true);
  }
  const d = ROLE_DEFAULT_PERMISSIONS[user.role]?.[key];
  return d === undefined ? true : !!d;
}

const LABELS = {
  addInventoryItem: 'إضافة صنف', editInventoryItem: 'تعديل صنف', importInventoryCSV: 'استيراد أصناف', bulkUpdatePrices: 'تحديث الأسعار المجمع',
  makeSale: 'إجراء بيع', makeReturn: 'عمل مرتجع', printInvoice: 'طباعة الفاتورة', viewTransactions: 'عرض المعاملات',
  addCustomer: 'إضافة عميل', importCustomersCSV: 'استيراد العملاء', viewCustomerHistory: 'عرض سجل العميل',
  addTicket: 'إضافة تذكرة', addSpareParts: 'إضافة قطع غيار للتذكرة', changeTicketStatus: 'تغيير حالة التذكرة',
  assignTechnician: 'تعيين فني', assignMaintenanceCenter: 'تعيين مركز صيانة', assignCallCenter: 'تعيين كول سنتر',
  exportReports: 'تصدير التقارير', exportPDF: 'تصدير PDF', printReports: 'طباعة التقارير',
  manageReturns: 'إدارة المرتجعات', manageReturnsWarehouse: 'إدارة مخزن المرتجعات',
  viewUserActivity: 'عرض نشاط المستخدمين', viewLoginHistory: 'عرض سجل الدخول', assignUsersToWarehouse: 'تعيين مستخدمين للفروع',
  backupData: 'النسخ الاحتياطي', restoreData: 'الاستعادة', manageTags: 'إدارة الوسوم', manageAPIKeys: 'مفاتيح API', manageIntegrations: 'التكاملات',
};

/** يرجّع true لو مسموح، وإلا يعرض رسالة ويرجّع false */
export function requirePerm(user, key) {
  if (canDo(user, key)) return true;
  showError(`مش عندك صلاحية «${LABELS[key] || key}» — اطلبها من مدير النظام`);
  return false;
}

/** صلاحيات هتتقفل فعليًا أول ما الأدمن يحفظ صلاحيات الموظف (false من القالب والشاشة الأم مفتوحة) */
export function pendingActionConflicts(perms = {}, permsVersion = 0) {
  if ((Number(permsVersion) || 0) >= PERMS_VERSION) return [];
  return Object.entries(ACTION_PARENT)
    .filter(([k, parent]) => perms[k] === false && parent && perms[parent] === true)
    .map(([k]) => ({ key: k, label: LABELS[k] || k }));
}
