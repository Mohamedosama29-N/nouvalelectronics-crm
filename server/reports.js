// 📊 تقارير بتتحسب على السيرفر بـ SQL (أسرع بكتير من تحميل آلاف الصفوف في المتصفح)
import { tsFromMillis } from '../src/firebase/turso/wire.js';
import { cairoDay, cairoDayStartMs } from './backup.js';

const J = (f) => `json_extract(data, '$.${f}')`;
const num = (f) => `COALESCE(CAST(${J(f)} AS REAL), 0)`;
const range = (from, to) => {
  const a = cairoDayStartMs(from || cairoDay(new Date(Date.now() - 29 * 86400000)));
  const b = cairoDayStartMs(cairoDay(new Date(cairoDayStartMs(to || cairoDay()) + 36 * 3600000)));
  const out = [tsFromMillis(a), tsFromMillis(b)];
  out.ms = [a, b];
  return out;
};

/**
 * 🆕 إيرادات الصيانة (فلوس اتقبضت على التذاكر) لكل فرع في الفترة.
 * - الدفعات المتسجلة في paymentHistory بتاريخها الفعلي
 * - التذاكر القديمة اللي قبل التسجيل ده (مفيهاش paymentHistory): المدفوع كله بتاريخ آخر تعديل
 */
function maintenanceSql(isoA, isoB, a, b, wh = '') {
  const whCol = `COALESCE(${J('assignedCenter')}, ${J('warehouseId')}, 'main')`;
  const whSql = wh ? ` AND ${whCol} = ?` : '';
  // 🛠️ نصيب الضريبة من كل دفعة على التذكرة (ضريبة التذكرة ÷ إجماليها) — الضريبة مش ربح
  const taxShare = `CASE WHEN json_type(data, '$.taxAmount') IN ('integer', 'real') AND json_type(data, '$.grandTotal') IN ('integer', 'real') AND ${J('grandTotal')} > 0 AND ${J('taxAmount')} > 0 THEN MIN(1.0, CAST(${J('taxAmount')} AS REAL) / ${J('grandTotal')}) ELSE 0 END`;
  return {
    sql: `SELECT wh, TOTAL(amount) AS maintenance, TOTAL(amount * share) AS tax, COUNT(*) AS payments FROM (
            SELECT ${whCol} AS wh, ${taxShare} AS share, CASE WHEN json_type(p.value, '$.amount') IN ('integer', 'real') AND ABS(json_extract(p.value, '$.amount')) < 1e9 THEN json_extract(p.value, '$.amount') ELSE 0 END AS amount
              FROM docs, json_each(docs.data, '$.paymentHistory') AS p
              WHERE docs.parent = 'tickets' AND COALESCE(${J('isDeleted')}, 0) = 0
                AND json_extract(p.value, '$.date') >= ? AND json_extract(p.value, '$.date') < ?${whSql}
            UNION ALL
            SELECT ${whCol} AS wh, ${taxShare} AS share, ${J('totalPaid')} AS amount FROM docs
              WHERE parent = 'tickets' AND COALESCE(${J('isDeleted')}, 0) = 0 AND json_array_length(COALESCE(json_extract(data, '$.paymentHistory'), '[]')) = 0
                AND json_type(data, '$.totalPaid') IN ('integer', 'real') AND ${J('totalPaid')} > 0 AND ${J('totalPaid')} < 1e9 AND ${J('updatedAt')} >= ? AND ${J('updatedAt')} < ?${whSql}
          ) GROUP BY wh`,
    args: wh ? [isoA, isoB, wh, a, b, wh] : [isoA, isoB, a, b],
  };
}

export async function maintenanceRevenue(c, { from, to, warehouseId = '' } = {}) {
  const r = range(from, to); const [a, b] = r;
  const q = maintenanceSql(new Date(r.ms[0]).toISOString(), new Date(r.ms[1]).toISOString(), a, b, warehouseId);
  const { rows } = await c.execute(q.sql, q.args);
  return { rows, total: rows.reduce((t, x) => t + (Number(x.maintenance) || 0), 0), tax: Math.round(rows.reduce((t, x) => t + (Number(x.tax) || 0), 0) * 100) / 100 };
}

/** مبيعات + تكلفة + مصروفات + صافي ربح لكل فرع (31 و33) */
export async function branchReport(c, { from, to } = {}) {
  const r0 = range(from, to); const [a, b] = r0;
  const mq = maintenanceSql(new Date(r0.ms[0]).toISOString(), new Date(r0.ms[1]).toISOString(), a, b);
  const [sales, cogs, exp, tick, maint] = await c.batch([
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh, COUNT(*) AS invoices, TOTAL(COALESCE(${J('finalTotal')}, ${J('total')}, 0)) AS revenue, TOTAL(${num('remaining')}) AS unpaid, TOTAL(${num('taxAmount')}) AS tax
            FROM docs WHERE parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh,
              TOTAL(CASE WHEN json_extract(i.value, '$.isService') = 1 OR json_extract(i.value, '$.underWarranty') = 1 THEN 0 ELSE COALESCE(CAST(json_extract(i.value, '$.cost') AS REAL), 0) * COALESCE(CAST(json_extract(i.value, '$.quantity') AS REAL), 1) END) AS cost,
              SUM(CASE WHEN json_extract(i.value, '$.isService') = 1 OR json_extract(i.value, '$.underWarranty') = 1 THEN 0 WHEN json_extract(i.value, '$.cost') IS NULL THEN 1 ELSE 0 END) AS missingCost
            FROM docs, json_each(docs.data, '$.items') AS i WHERE docs.parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh, TOTAL(${num('amount')}) AS expenses FROM docs WHERE parent = 'expenses' AND ${J('date')} >= ? AND ${J('date')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('assignedCenter')}, ${J('warehouseId')}, 'main') AS wh, COUNT(*) AS tickets FROM docs WHERE parent = 'tickets' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ? GROUP BY wh`, args: [a, b] },
    mq,
  ]);
  const out = {};
  const row = (wh) => (out[wh] ||= { warehouseId: wh, invoices: 0, revenue: 0, unpaid: 0, tax: 0, cost: 0, missingCost: 0, expenses: 0, tickets: 0, maintenance: 0 });
  sales.rows.forEach((r) => Object.assign(row(r.wh), { invoices: r.invoices, revenue: r.revenue, unpaid: r.unpaid, tax: r.tax || 0 }));
  cogs.rows.forEach((r) => Object.assign(row(r.wh), { cost: r.cost, missingCost: r.missingCost }));
  exp.rows.forEach((r) => { row(r.wh).expenses = r.expenses; });
  tick.rows.forEach((r) => { row(r.wh).tickets = r.tickets; });
  // 🛠️ فلوس الصيانة اللي اتقبضت على التذاكر مكانتش داخلة في ربح الفرع خالص
  maint.rows.forEach((r) => { row(r.wh).maintenance = r.maintenance; row(r.wh).maintTax = Math.round((Number(r.tax) || 0) * 100) / 100; });
  // 🛠️ الضريبة المحصّلة مش ربح (بتتورّد للضرايب) — كانت داخلة في مجمل وصافي ربح الفرع
  return Object.values(out).map((r) => {
    const mt = r.maintTax || 0;
    return { ...r, maintTax: mt, tax: r.tax + mt, salesTax: r.tax, gross: r.revenue - r.tax + r.maintenance - mt - r.cost, net: r.revenue - r.tax + r.maintenance - mt - r.cost - r.expenses };
  });
}

/** الأصناف الراكدة: عليها رصيد ومااتباعتش من N يوم (21) */
export async function deadStock(c, { days = 90, warehouseId = '' } = {}) {
  const cutoff = tsFromMillis(Date.now() - Number(days) * 86400000);
  const args = [cutoff];
  let whSql = '';
  if (warehouseId) { whSql = `AND COALESCE(${J('warehouseId')}, 'main') = ?`; args.push(warehouseId); }
  const { rows } = await c.execute(`
    WITH sold AS (
      SELECT json_extract(i.value, '$.id') AS itemId, MAX(${J('timestamp')}) AS lastSale
      FROM docs, json_each(docs.data, '$.items') AS i WHERE docs.parent = 'transactions' AND ${J('type')} = 'sell' GROUP BY itemId
    )
    SELECT d.id, json_extract(d.data, '$.name') AS name, json_extract(d.data, '$.serialNumber') AS serial, json_extract(d.data, '$.category') AS category,
           COALESCE(json_extract(d.data, '$.warehouseId'), 'main') AS warehouseId, CAST(json_extract(d.data, '$.quantity') AS REAL) AS qty,
           COALESCE(CAST(json_extract(d.data, '$.cost') AS REAL), 0) AS cost, COALESCE(CAST(json_extract(d.data, '$.price') AS REAL), 0) AS price,
           sold.lastSale, d.created_at AS createdMs
    FROM docs d LEFT JOIN sold ON sold.itemId = d.id
    WHERE d.parent = 'inventory' AND COALESCE(json_extract(d.data, '$.isDeleted'), 0) = 0 AND CAST(json_extract(d.data, '$.quantity') AS REAL) > 0
      AND (sold.lastSale IS NULL OR sold.lastSale < ?) ${whSql.replace(/json_extract\(data/g, 'json_extract(d.data')}
    ORDER BY qty * cost DESC LIMIT 2000`, args);
  return rows.map((r) => ({ ...r, value: r.qty * (r.cost || r.price), lastSale: r.lastSale ? r.lastSale.slice(4, 14) : null }));
}

/** عمولات الفنيين: التذاكر اللي اتسلمت في الفترة لكل فني (28) */
export async function commissions(c, { from, to, warehouseId = '' } = {}) {
  const r = range(from, to); const [a, b] = r;
  const isoA = new Date(r.ms[0]).toISOString(); const isoB = new Date(r.ms[1]).toISOString();
  const whSql = warehouseId ? `AND COALESCE(${J('assignedCenter')}, ${J('warehouseId')}, 'main') = ?` : '';
  const { rows } = await c.execute(`
    SELECT ${J('assignedTechnician')} AS tech, COUNT(*) AS tickets, TOTAL(CASE WHEN json_type(data, '$.grandTotal') IN ('integer', 'real') THEN json_extract(data, '$.grandTotal') ELSE ${num('totalCost')} END) AS total, TOTAL(${num('totalPaid')}) AS paid
    FROM docs WHERE parent = 'tickets' AND ${J('assignedTechnician')} IS NOT NULL AND ${J('assignedTechnician')} != ''
      AND ${J('status')} IN ('delivered_to_customer', 'closed', 'delivered_asc')
      AND ((${J('deliveredAt')} >= ? AND ${J('deliveredAt')} < ?) OR (${J('deliveredAt')} IS NULL AND ${J('updatedAt')} >= ? AND ${J('updatedAt')} < ?)) ${whSql}
    GROUP BY tech ORDER BY total DESC`, warehouseId ? [isoA, isoB, a, b, warehouseId] : [isoA, isoB, a, b]);
  return rows;
}

/** فحص الضمان بالسيريال: اتباع إمتى ومن أنهي فرع ومين باعه (29) */
export async function warrantyLookup(c, { serial } = {}) {
  const s = String(serial || '').trim();
  if (s.length < 3) return [];
  const { rows } = await c.execute(`
    SELECT docs.id, ${J('invoiceNumber')} AS invoiceNumber, ${J('timestamp')} AS at, ${J('customerName')} AS customer, ${J('phone')} AS phone,
           COALESCE(${J('warehouseId')}, 'main') AS warehouseId, ${J('operator')} AS seller,
           json_extract(i.value, '$.name') AS item, json_extract(i.value, '$.serialNumber') AS serial,
           json_extract(i.value, '$.warrantyEndDate') AS warrantyEnd, json_extract(i.value, '$.warrantyMonths') AS warrantyMonths
    FROM docs, json_each(docs.data, '$.items') AS i
    WHERE docs.parent = 'transactions' AND ${J('type')} = 'sell' AND UPPER(json_extract(i.value, '$.serialNumber')) = UPPER(?)
    ORDER BY at DESC LIMIT 20`, [s]);
  const today = cairoDay();
  return rows.map((r) => ({ ...r, at: r.at ? r.at.slice(4, 14) : null, inWarranty: !!r.warrantyEnd && r.warrantyEnd >= today }));
}

/** ملخص يوم (للتقرير على واتساب) (35) */
export async function dailyStats(c, { day, warehouseId = '' } = {}) {
  const d = day || cairoDay();
  const r = range(d, d); const [a, b] = r;
  const W = (col) => (warehouseId ? ` AND ${col} = ?` : '');
  const A = (...x) => (warehouseId ? [...x, warehouseId] : x);
  const txWh = `COALESCE(${J('warehouseId')}, 'main')`; const tkWh = `COALESCE(${J('assignedCenter')}, ${J('warehouseId')}, 'main')`;
  const mq = maintenanceSql(new Date(r.ms[0]).toISOString(), new Date(r.ms[1]).toISOString(), a, b, warehouseId);
  const [s, t, done, e, m] = await c.batch([
    { sql: `SELECT COUNT(*) AS n, TOTAL(COALESCE(${J('finalTotal')}, ${J('total')}, 0)) AS sum FROM docs WHERE parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ?${W(txWh)}`, args: A(a, b) },
    { sql: `SELECT COUNT(*) AS n FROM docs WHERE parent = 'tickets' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ?${W(tkWh)}`, args: A(a, b) },
    { sql: `SELECT COUNT(*) AS n FROM docs WHERE parent = 'tickets' AND ${J('status')} = 'delivered_to_customer' AND ${J('updatedAt')} >= ? AND ${J('updatedAt')} < ?${W(tkWh)}`, args: A(a, b) },
    { sql: `SELECT TOTAL(${num('amount')}) AS sum FROM docs WHERE parent = 'expenses' AND ${J('date')} >= ? AND ${J('date')} < ?${W(txWh)}`, args: A(a, b) },
    mq,
  ]);
  const { rows: low } = await c.execute(`SELECT COUNT(*) AS n FROM docs WHERE parent = 'inventory' AND COALESCE(${J('isDeleted')}, 0) = 0 AND CAST(${J('quantity')} AS REAL) <= COALESCE(CAST(${J('minStock')} AS REAL), 2)${W(txWh)}`, warehouseId ? [warehouseId] : []);
  const maintenance = m.rows.reduce((t2, x) => t2 + (Number(x.maintenance) || 0), 0);
  return { day: d, invoices: s.rows[0].n, sales: s.rows[0].sum, maintenance, newTickets: t.rows[0].n, delivered: done.rows[0].n, expenses: e.rows[0].sum, lowStock: low[0].n };
}

/** سجل تغيير الأسعار من سجل التعديلات (auditTrail) (32) */
export async function priceLog(c, { days = 30 } = {}) {
  const since = tsFromMillis(Date.now() - Number(days) * 86400000);
  const { rows } = await c.execute(`
    SELECT ${J('docId')} AS itemId, ${J('label')} AS label, ${J('by')} AS by, ${J('at')} AS at, json_extract(ch.value, '$.field') AS field,
           json_extract(ch.value, '$.before') AS before, json_extract(ch.value, '$.after') AS after
    FROM docs, json_each(docs.data, '$.changes') AS ch
    WHERE docs.parent = 'auditTrail' AND ${J('coll')} = 'inventory' AND json_extract(ch.value, '$.field') IN ('price', 'cost') AND ${J('at')} >= ?
    ORDER BY at DESC LIMIT 1000`, [since]);
  return rows.map((r) => ({ ...r, at: r.at ? r.at.slice(4, 20).replace('T', ' ') : '' }));
}

// ------------------------------------------------------------------ بحث مباشر (من غير «تحديث فهارس البحث») (7)
const AR = [['[أإآٱ]', 'ا'], ['ة', 'ه'], ['ى', 'ي'], ['ؤ', 'و'], ['ئ', 'ي'], ['[ً-ْـ]', '']];
export const normAr = (s) => AR.reduce((t, [a, b]) => t.replace(new RegExp(a, 'g'), b), String(s || '').toLowerCase()).replace(/\s+/g, ' ').trim();
const sqlNorm = (e) => AR.slice(0, 5).reduce((x, [a, b]) => a.startsWith('[') ? [...a.slice(1, -1)].reduce((y, ch) => `replace(${y}, '${ch}', '${b}')`, x) : `replace(${x}, '${a}', '${b}')`, `lower(${e})`);
const SEARCH_FIELDS = { inventory: ['name', 'serialNumber', 'category', 'location', 'notes'], customers: ['name', 'phone', 'email'], tickets: ['ticketNumber', 'customerName', 'customerPhone', 'device', 'deviceModel', 'serialNumber'] };

export async function search(c, { coll, text, limit = 50, warehouseId = '', includeDeleted = false } = {}) {
  const fields = SEARCH_FIELDS[coll];
  if (!fields) return [];
  // 🛠️ "الغلاية" مكانتش بتلاقي "غطاء غلاية"، و"-920" مكانتش بتلاقي سيريال 920:
  // بنشيل "ال" من أول الكلمة والعلامات من أطرافها (البحث substring فـ"غلايه" بتلاقي الاتنين)
  const words = [...new Set(normAr(text).split(/[\s,()+]+/)
    .map((w) => w.replace(/^[-_./]+|[-_./]+$/g, ''))
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .filter(Boolean))].slice(0, 6);
  if (!words.length) return [];
  const hay = sqlNorm(`${fields.map((f) => `COALESCE(${J(f)}, '')`).join(" || ' ' || ")} || ' ' || COALESCE((SELECT group_concat(value, ' ') FROM json_each(data, '$.tags')), '')`);
  const args = [coll];
  const where = ['parent = ?'];
  for (const w of words) { where.push(`instr(${hay}, ?) > 0`); args.push(w); }
  if (!includeDeleted) where.push(`COALESCE(${J('isDeleted')}, 0) = 0`);
  if (warehouseId && coll === 'inventory') { where.push(`COALESCE(${J('warehouseId')}, 'main') = ?`); args.push(warehouseId); }
  const { rows } = await c.execute(`SELECT path, ver, data FROM docs WHERE ${where.join(' AND ')} ORDER BY ${J(fields[0])} LIMIT ${Math.min(Number(limit) || 50, 500)}`, args);
  return rows;
}

/**
 * 🆕 حركة صنف واحد: المستندات اللي فيها الصنف بس (فواتير/تحويلات/مرتجعات/تذاكر) بـ SQL.
 * قبل كده شاشة «حركة الصنف» كانت بتحمّل كل فواتير وتحويلات ومرتجعات الفترة (لحد 60 ألف مستند)
 * عشان تلاقي صنف واحد — ده كان أكبر مستهلك لحصة القراءات المجانية.
 */
export async function itemMovementDocs(c, { itemId = '', serial = '', from, to } = {}) {
  const [a, b] = range(from, to);
  const id = String(itemId); const sn = String(serial);
  const [tx, tr, rt, tk] = await c.batch([
    { sql: `SELECT path, data FROM docs WHERE parent = 'transactions' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ?
              AND EXISTS (SELECT 1 FROM json_each(docs.data, '$.items') i WHERE json_extract(i.value, '$.id') = ? OR (? != '' AND CAST(json_extract(i.value, '$.serialNumber') AS TEXT) = ?)) LIMIT 2000`, args: [a, b, id, sn, sn] },
    { sql: `SELECT path, data FROM docs WHERE parent = 'transfers' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ?
              AND (CAST(${J('serialNumber')} AS TEXT) = ? OR EXISTS (SELECT 1 FROM json_each(docs.data, '$.items') i WHERE CAST(json_extract(i.value, '$.serialNumber') AS TEXT) = ?)) LIMIT 2000`, args: [a, b, sn, sn] },
    { sql: `SELECT path, data FROM docs WHERE parent = 'returns' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ?
              AND (${J('deductedInventoryId')} = ? OR CAST(${J('serialNumber')} AS TEXT) = ?) LIMIT 2000`, args: [a, b, id, sn] },
    { sql: `SELECT path, data FROM docs WHERE parent = 'tickets' AND COALESCE(${J('updatedAt')}, ${J('createdAt')}) >= ?
              AND EXISTS (SELECT 1 FROM json_each(docs.data, '$.spareParts') i WHERE json_extract(i.value, '$.id') = ?) LIMIT 2000`, args: [a, id] },
  ]);
  return { transactions: tx.rows, transfers: tr.rows, returns: rt.rows, tickets: tk.rows };
}
