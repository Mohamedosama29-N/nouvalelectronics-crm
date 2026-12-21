// @ts-check
// 💰 تعريف واحد للأرقام المالية في السيستم كله.
// قبل كده كل شاشة كانت بتحسب "إجمالي الفاتورة" و"البيع" و"الكاش" بطريقتها
// (finalTotal || total في مكان، finalTotal ?? total في مكان، finalTotal بس في مكان تالت)
// فالداشبورد والتقارير والفواتير وملف العميل كانوا بيطلعوا أرقام مختلفة لنفس الفترة.
// أي حساب مالي جديد لازم يستخدم الدوال دي.

const num = (v) => {
  const x = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** إجمالي الفاتورة النهائي (بعد الخصم والضريبة والرسوم). finalTotal = 0 يفضل صفر (فاتورة ضمان). */
export const txAmount = (t) => {
  if (!t) return 0;
  if (t.finalTotal !== undefined && t.finalTotal !== null && t.finalTotal !== '') return num(t.finalTotal);
  return num(t.total);
};

/** المدفوع فعلاً من الفاتورة */
export const txPaid = (t) => {
  if (!t) return 0;
  if (t.totalPaid !== undefined && t.totalPaid !== null && t.totalPaid !== '') return num(t.totalPaid);
  return txAmount(t);
};

/** المتبقي على العميل */
export const txRemaining = (t) => {
  if (!t) return 0;
  if (t.remaining !== undefined && t.remaining !== null && t.remaining !== '') return Math.max(0, num(t.remaining));
  return Math.max(0, txAmount(t) - txPaid(t));
};

export const isSaleTx = (t) => !!t && (!t.type || t.type === 'sell');
export const isReturnTx = (t) => !!t && t.type === 'return';

export const PAYMENT_METHODS = ['cash', 'card', 'instapay', 'wallet', 'transfer'];

/**
 * كل الدفعات اللي اتسجلت على الفاتورة: [{ amount, method, date(Date|null), by }]
 * - paymentHistory لو موجود (البيع + أي تحصيل أقساط بعد كده)
 * - وإلا paymentSplit (دفع مقسّم)
 * - وإلا دفعة واحدة بطريقة الدفع وبتاريخ الفاتورة
 */
export function paymentsOf(t, toDate = (x) => (x?.toDate ? x.toDate() : x ? new Date(x) : null)) {
  if (!t) return [];
  const invDate = toDate(t.timestamp);
  const hist = Array.isArray(t.paymentHistory) ? t.paymentHistory.filter((p) => p && num(p.amount)) : [];
  if (hist.length) {
    return hist.map((p) => {
      const d = p.date ? toDate(p.date) : invDate;
      return { amount: num(p.amount), method: p.method || t.paymentMethod || 'cash', date: d && !Number.isNaN(d.getTime?.()) ? d : invDate, by: p.by || t.operator || '' };
    });
  }
  if (t.paymentMethod === 'split' && t.paymentSplit && typeof t.paymentSplit === 'object') {
    return Object.entries(t.paymentSplit)
      .filter(([, v]) => num(v) > 0)
      .map(([method, v]) => ({ amount: num(v), method, date: invDate, by: t.operator || '' }));
  }
  const paid = txPaid(t);
  return paid ? [{ amount: paid, method: t.paymentMethod || 'cash', date: invDate, by: t.operator || '' }] : [];
}

/** المدفوع حسب طريقة الدفع { cash, card, ... } */
export function paidByMethod(t) {
  const out = {};
  paymentsOf(t).forEach((p) => { out[p.method] = (out[p.method] || 0) + p.amount; });
  return out;
}

/**
 * حساب الفاتورة — نفس المعادلة في نقطة البيع وفي البيع من ملف العميل:
 * القطع (القطعة تحت الضمان بصفر) - الخصم + الضريبة + رسوم التركيب + الخدمات (الخدمات مش بتتخصم ولا عليها ضريبة)
 */
export function computeInvoiceTotals(cart = [], invoice = {}, settings = {}) {
  let subtotal = 0;
  let servicesAmount = 0;
  let taxableServices = 0; // 🆕 فك وتركيب جاي من تذكرة عليه ضريبة (taxable)
  cart.forEach((item) => {
    const q = num(item.quantity) || 1;
    if (item.isService) { servicesAmount += num(item.price) * q; if (item.taxable) taxableServices += num(item.price) * q; }
    else subtotal += (item.underWarranty ? 0 : num(item.price)) * q;
  });
  const dv = num(invoice.discount);
  let discountAmount = invoice.discountType === 'percent' ? (subtotal * dv) / 100 : dv;
  discountAmount = Math.max(0, Math.min(discountAmount, subtotal));
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  // 🛠️ قبل كده `Number(taxRate) || 14` كان بيخلّي نسبة 0% تتحسب 14%
  const rawRate = invoice.taxRate ?? settings.taxRate; // فاتورة من تذكرة: نسبة التذكرة نفسها
  const taxRate = rawRate === undefined || rawRate === null || rawRate === '' ? 14 : num(rawRate);
  const taxAmount = invoice.taxEnabled ? (taxableAmount + taxableServices) * (taxRate / 100) : 0;
  const fee = (settings.installationFees || []).find((f) => f.id === invoice.installationFeeId);
  const installAmount = num(fee?.value);
  const finalTotal = Math.round(taxableAmount + taxAmount + installAmount + servicesAmount);
  // 🛠️ كسور الحساب العشري (210.00000000000003) كانت بتتخزن في الفاتورة وتطلع في التقارير/الطباعة
  const r2 = (x) => Math.round(x * 100) / 100;
  return { subtotal: r2(subtotal), discountAmount: r2(discountAmount), taxAmount: r2(taxAmount), installAmount, servicesAmount: r2(servicesAmount), finalTotal };
}
