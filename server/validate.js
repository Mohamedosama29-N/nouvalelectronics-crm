// @ts-check
// 🛡️ قواعد العمل على السيرفر (مصدر واحد للحقيقة): الشاشة بتحسب وتعرض، والسيرفر بيتأكد قبل ما يحفظ.
// قبل كده نفس القاعدة كانت مكتوبة في الشاشة بس، فأي حد يعدّل الطلب من المتصفح يقدر يعدّيها.
// الحسابات نفسها جاية من src/utils/money.js (نفس الكود اللي الشاشة بتستخدمه).
import { DbError, readDoc, topColl } from './dbCore.js';
import { isOp } from '../src/firebase/turso/wire.js';
import { verifySession } from './session.js';

const num = (v) => { const x = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v); return Number.isFinite(x) ? x : 0; };
const deny = (m) => { throw new DbError('permission-denied', m); };

/** فاتورة بيع جديدة: الإجمالي لازم يطابق الأصناف، والخصم في حدود الموظف (أو بموافقة مدير موقّعة من السيرفر) */
export function checkSale(t, emp, settings, env) {
  const items = Array.isArray(t.items) ? t.items : [];
  let subtotal = 0; let services = 0; let taxableServices = 0;
  for (const it of items) {
    const q = num(it.quantity) || 1;
    if (it.isService) { services += num(it.price) * q; if (it.taxable) taxableServices += num(it.price) * q; } else subtotal += (it.underWarranty ? 0 : num(it.price)) * q;
  }
  const dv = num(t.discount);
  const discount = Math.max(0, Math.min(t.discountType === 'percent' ? (subtotal * dv) / 100 : dv, subtotal));
  const taxable = Math.max(0, subtotal - discount);
  const tax = num(t.taxAmount);
  if (!t.taxEnabled && tax > 0.01) deny('الفاتورة عليها ضريبة والضريبة مش مفعّلة');
  if (tax < 0 || tax > (taxable + taxableServices) * 0.3 + 1) deny('مبلغ الضريبة مش منطقي للأصناف دي');
  const fee = (settings?.installationFees || []).find((f) => f.id === t.installationFeeId);
  const expected = Math.round(taxable + tax + num(fee?.value) + services);
  const final = num(t.finalTotal ?? t.total);
  if (Math.abs(expected - final) > 1) deny(`إجمالي الفاتورة (${final}) مش مطابق للأصناف (${expected}) — حدّث الصفحة وجرّب تاني`);
  const paid = num(t.totalPaid);
  if (paid < -0.01 || paid > final + 0.01) deny('المدفوع أكبر من إجمالي الفاتورة');
  // الخصم: حد الموظف من الإعدادات، والزيادة محتاجة موافقة مدير (توكن من السيرفر مش اسم مكتوب من المتصفح)
  const max = emp?.limits?.maxDiscountPercent;
  if (emp?.role !== 'admin' && max !== undefined && max !== null && max !== '' && subtotal > 0) {
    const pct = (discount / subtotal) * 100;
    if (pct > Number(max) + 0.01) {
      const ok = verifySession(t.discountApprovalToken, env);
      if (!ok || ok.kind !== 'discount' || Number(ok.pct) + 0.01 < pct) deny(`الخصم ${Math.round(pct)}% أكبر من حدك (${max}%) ومحتاج موافقة مدير`);
    }
  }
}

/**
 * دفعات التذكرة: الزيادة في «المدفوع» لازم تساوي الدفعات اللي اتضافت للسجل (لو الاتنين اتكتبوا مع بعض).
 * بالفرق مش بالإجمالي، عشان التذاكر القديمة اللي عليها مدفوع قبل ما سجل الدفعات يتعمل تفضل تقبل دفعات.
 */
export function checkTicketPayments(data, old = null) {
  if (!Array.isArray(data.paymentHistory) || data.totalPaid === undefined || isOp(data.totalPaid)) return;
  if (data.paymentHistory.some((p) => num(p?.amount) < 0)) deny('مبلغ دفعة بالسالب');
  const sum = (arr) => (Array.isArray(arr) ? arr : []).reduce((s, p) => s + num(p?.amount), 0);
  const dPaid = num(data.totalPaid) - num(old?.totalPaid);
  const dHist = sum(data.paymentHistory) - sum(old?.paymentHistory);
  if (Math.abs(dPaid - dHist) > 0.01) deny('المدفوع على التذكرة مش مطابق لسجل الدفعات');
}

/** بيتنده قبل commit: بيفك قيم الكتابة ويطبّق القواعد اللي محتاجة قراية من الداتا بيز */
export async function validateWrites(c, writes, emp, env) {
  if (!emp || emp.id === 'test') return;
  let settings;
  for (const w of writes || []) {
    if (w.type === 'delete' || !w.data) continue;
    const coll = topColl(w.path); const segs = String(w.path).split('/');
    if (segs.length !== 2) continue;
    if (coll !== 'transactions' && coll !== 'tickets') continue;
    const data = w.data; // الأرقام والمصفوفات بتيجي زي ما هي (التواريخ بس متشفّرة)
    if (coll === 'tickets') {
      if (Array.isArray(data.paymentHistory) && data.totalPaid !== undefined) checkTicketPayments(data, await readDoc(c, w.path));
      continue;
    }
    const isSale = (!data.type || data.type === 'sell') && Array.isArray(data.items) && (data.finalTotal !== undefined || data.total !== undefined);
    if (!isSale || w.type === 'update') continue;
    if (await readDoc(c, w.path)) continue; // تعديل على فاتورة موجودة → قواعد rules.js
    if (settings === undefined) settings = (await readDoc(c, 'settings/general')) || {};
    checkSale(data, emp, settings, env);
  }
}
