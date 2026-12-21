// @ts-check
// 🧾 حساب التذكرة للعميل: قطع الغيار + فك وتركيب/رسوم + ضريبة = الإجمالي اللي هيتدفع
// totalCost فضل زي ما هو = إجمالي قطع الغيار (بيتعدل لما قطعة تتضاف/تتشال)،
// والإجمالي للعميل في grandTotal، والمتبقي = grandTotal − المدفوع.
// نفس المعادلة في نقطة البيع (utils/money.computeInvoiceTotals) لما الفاتورة تطلع من التذكرة.
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const r2 = (x) => Math.round(x * 100) / 100;

export function ticketPartsTotal(t = {}) {
  const tc = Number(t.totalCost);
  if (t.totalCost !== undefined && t.totalCost !== null && t.totalCost !== '' && Number.isFinite(tc)) return tc;
  return (t.spareParts || []).reduce((a, p) => a + num(p.price) * (num(p.quantity) || 1), 0);
}

/** settings: الإعدادات العامة (نسبة الضريبة الافتراضية) */
export function ticketTotals(t = {}, settings = {}) {
  const parts = r2(ticketPartsTotal(t));
  const fees = (Array.isArray(t.fees) ? t.fees : []).map((f) => ({ ...f, amount: num(f.amount) })).filter((f) => f.amount);
  const feesTotal = r2(fees.reduce((a, f) => a + f.amount, 0));
  const rawRate = t.taxRate ?? settings.taxRate;
  const taxRate = rawRate === undefined || rawRate === null || rawRate === '' ? 14 : num(rawRate);
  const taxBase = parts + (t.taxOnFees ? feesTotal : 0);
  const taxAmount = t.taxEnabled ? r2((taxBase * taxRate) / 100) : 0;
  const grandTotal = Math.round(parts + feesTotal + taxAmount);
  return { parts, fees, feesTotal, taxRate, taxAmount, grandTotal };
}

/** المطلوب من العميل على التذكرة (الإجمالي لو اتحسب، وإلا قطع الغيار زي الأول) */
export function ticketDue(t = {}) {
  const g = Number(t.grandTotal);
  if (t.grandTotal !== undefined && t.grandTotal !== null && Number.isFinite(g)) return g;
  return ticketPartsTotal(t);
}

export const ticketRemaining = (t = {}) => Math.max(0, r2(ticketDue(t) - num(t.totalPaid)));

/** الحقول اللي بتتحفظ على التذكرة بعد أي تغيير في القطع أو الرسوم أو الضريبة */
export function ticketMoneyPatch(t = {}, settings = {}) {
  const x = ticketTotals(t, settings);
  const hasCharges = x.fees.length > 0 || !!t.taxEnabled;
  return {
    ...(hasCharges || t.grandTotal !== undefined ? { grandTotal: x.grandTotal, taxAmount: x.taxAmount, feesTotal: x.feesTotal } : {}),
    remaining: Math.max(0, r2((hasCharges || t.grandTotal !== undefined ? x.grandTotal : x.parts) - num(t.totalPaid))),
  };
}
