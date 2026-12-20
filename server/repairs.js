// 🩹 إصلاح بيانات اتخزنت غلط زمان
//
// دفعات التذاكر: الكود القديم كان بيعمل `(totalPaid || 0) + amount` والمبلغ جاي من خانة نص،
// فبدل ما يجمع كان بيلزق الأرقام جنب بعض: "0" + "150" = "0150"، وبعدها "0150" + "150" = "0150150"…
// النتيجة: «المدفوع» في التذكرة رقم عملاق، وده بيبوّظ إيرادات الصيانة وصافي الربح في كل التقارير.
// الحل: نرجع نحسب الدفعات من سجل التذكرة («إضافة دفعة: 150 ج» بتاريخها ومين عملها)
// ونكتب totalPaid / remaining / paymentHistory أرقام صح.
import { commit, readDoc } from './dbCore.js';
import { decodeValue } from '../src/firebase/turso/wire.js';

const AR = '٠١٢٣٤٥٦٧٨٩';
const toLatin = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).replace(/[٬،,]/g, '');
export const cleanNumber = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = toLatin(v).trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const isoOf = (v) => {
  if (!v) return null;
  if (typeof v === 'string' && v.startsWith('@ts:')) return v.slice(4).replace(/(\.\d{3})\d*Z$/, '$1Z');
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** الدفعات من سجل التذكرة */
export function paymentsFromHistory(history = []) {
  const out = [];
  for (const h of Array.isArray(history) ? history : []) {
    const m = /إضافة دفعة:\s*(-?[\d٠-٩.,٬]+)/.exec(String(h?.action || ''));
    if (!m) continue;
    const amount = cleanNumber(m[1]);
    if (amount === null || amount === 0) continue;
    out.push({ amount, method: 'cash', date: isoOf(h.timestamp), by: h.by || '' });
  }
  return out;
}

/** التذكرة محتاجة إصلاح؟ (مبالغ متخزنة كنص أو مش منطقية) */
export function ticketPaymentFix(t) {
  const paidNum = cleanNumber(t.totalPaid);
  const costNum = cleanNumber(t.totalCost);
  const partsCost = (t.spareParts || []).reduce((a, p) => a + (cleanNumber(p.price) || 0) * (cleanNumber(p.quantity) || 1), 0);
  const partsTotal = costNum !== null ? costNum : partsCost;
  // لو التذكرة عليها فك وتركيب/ضريبة، المطلوب هو الإجمالي للعميل
  const grand = cleanNumber(t.grandTotal);
  const cost = grand !== null ? grand : partsTotal;
  const fromHist = paymentsFromHistory(t.history);
  const ph = Array.isArray(t.paymentHistory) ? t.paymentHistory : [];
  const phBad = ph.some((p) => typeof p?.amount !== 'number');
  const broken = (t.totalPaid !== undefined && typeof t.totalPaid !== 'number')
    || (t.totalCost !== undefined && typeof t.totalCost !== 'number')
    || (t.remaining !== undefined && typeof t.remaining !== 'number')
    || phBad
    // رقم «مدفوع» أكبر من 1000 ضعف التكلفة = أرقام اتلزقت في بعض قبل ما تتحول لرقم
    || (paidNum !== null && paidNum > 0 && cost > 0 && paidNum > cost * 1000)
    || (paidNum !== null && paidNum > 1e9);
  if (!broken) return null;
  let payments;
  if (ph.length && !phBad) payments = ph;
  else if (ph.length) payments = ph.map((p) => ({ ...p, amount: cleanNumber(p.amount) || 0 })).filter((p) => p.amount);
  else payments = fromHist;
  let totalPaid = payments.reduce((a, p) => a + p.amount, 0);
  // مفيش سجل دفعات خالص والرقم نفسه سليم → نسيبه
  if (!payments.length && paidNum !== null && paidNum <= Math.max(cost, 0) * 1000 && paidNum < 1e9) totalPaid = paidNum;
  totalPaid = Math.round(totalPaid * 100) / 100;
  return {
    totalPaid,
    totalCost: Math.round(partsTotal * 100) / 100,
    remaining: Math.max(0, Math.round((cost - totalPaid) * 100) / 100),
    ...(payments.length ? { paymentHistory: payments } : {}),
    paymentsRepairedAt: new Date().toISOString(),
  };
}

export async function repairTicketPayments(conn, { max = 2000 } = {}) {
  const { rows } = await conn.execute(`SELECT path FROM docs WHERE parent = 'tickets' AND (
      json_type(data, '$.totalPaid') = 'text' OR json_type(data, '$.totalCost') = 'text' OR json_type(data, '$.remaining') = 'text'
      OR CAST(json_extract(data, '$.totalPaid') AS REAL) > 1e9
      OR (CAST(json_extract(data, '$.totalCost') AS REAL) > 0 AND CAST(json_extract(data, '$.totalPaid') AS REAL) > 1000 * CAST(json_extract(data, '$.totalCost') AS REAL))
      OR EXISTS (SELECT 1 FROM json_each(docs.data, '$.paymentHistory') p WHERE json_type(p.value, '$.amount') != 'integer' AND json_type(p.value, '$.amount') != 'real')
    ) LIMIT ?`, [max]);
  let fixed = 0;
  for (const r of rows) {
    const raw = await readDoc(conn, r.path);
    if (!raw) continue;
    const plain = decodeValue(raw, { ts: (sec, ns) => new Date(sec * 1000 + Math.floor(ns / 1e6)).toISOString(), geo: (a, b) => ({ a, b }), ref: (p) => p, bytes: (b) => b });
    const patch = ticketPaymentFix(plain);
    if (!patch) continue;
    await commit(conn, { writes: [{ type: 'update', path: r.path, data: patch }] });
    fixed += 1;
  }
  return { checked: rows.length, fixed };
}
