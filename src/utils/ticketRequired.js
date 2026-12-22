// @ts-check
// ✅ الخانات الإجبارية في التذكرة الجديدة — الشاشة بتعلّم الناقص بالأحمر وماتحفظش غير لما يكمل
/** @type {{ key: string, label: string }[]} */
export const REQUIRED_TICKET_FIELDS = [
  { key: 'customerName', label: 'اسم العميل' },
  { key: 'customerPhone', label: 'رقم الموبايل' },
  { key: 'device', label: 'مجموعة المنتج' },
  { key: 'deviceModel', label: 'الموديل' },
  { key: 'deviceSerial', label: 'الجهاز (السيريال)' },
  { key: 'warrantyStatus', label: 'حالة الضمان' },
  { key: 'assignedMaintenanceCenter', label: 'مركز الصيانة الأقرب' },
  { key: 'status', label: 'الحالة' },
];

/** موبايل مصري: 11 رقم يبدأ بـ 01 (بنتجاهل المسافات والشَرط و+20) */
export const isEgMobile = (v) => /^01[0125]\d{8}$/.test(String(v || '').replace(/[\s-]/g, '').replace(/^\+?20(?=1)/, '0'));

/**
 * @param {Record<string, any>} t
 * @returns {{ key: string, label: string }[]} الخانات الناقصة أو الغلط
 */
export function missingTicketFields(t) {
  const out = REQUIRED_TICKET_FIELDS.filter(({ key }) => !String(t?.[key] ?? '').trim());
  if (String(t?.customerPhone || '').trim() && !isEgMobile(t.customerPhone)) out.push({ key: 'customerPhone', label: 'رقم الموبايل (11 رقم يبدأ بـ 01)' });
  return out;
}
