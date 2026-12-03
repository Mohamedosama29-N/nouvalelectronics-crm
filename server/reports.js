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

/** مبيعات + تكلفة + مصروفات + صافي ربح لكل فرع (31 و33) */
export async function branchReport(c, { from, to } = {}) {
  const [a, b] = range(from, to);
  const [sales, cogs, exp, tick] = await c.batch([
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh, COUNT(*) AS invoices, TOTAL(COALESCE(${J('finalTotal')}, ${J('total')}, 0)) AS revenue, TOTAL(${num('remaining')}) AS unpaid
            FROM docs WHERE parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh,
              TOTAL(CASE WHEN json_extract(i.value, '$.isService') = 1 OR json_extract(i.value, '$.underWarranty') = 1 THEN 0 ELSE COALESCE(CAST(json_extract(i.value, '$.cost') AS REAL), 0) * COALESCE(CAST(json_extract(i.value, '$.quantity') AS REAL), 1) END) AS cost,
              SUM(CASE WHEN json_extract(i.value, '$.isService') = 1 OR json_extract(i.value, '$.underWarranty') = 1 THEN 0 WHEN json_extract(i.value, '$.cost') IS NULL THEN 1 ELSE 0 END) AS missingCost
            FROM docs, json_each(docs.data, '$.items') AS i WHERE docs.parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('warehouseId')}, 'main') AS wh, TOTAL(${num('amount')}) AS expenses FROM docs WHERE parent = 'expenses' AND ${J('date')} >= ? AND ${J('date')} < ? GROUP BY wh`, args: [a, b] },
    { sql: `SELECT COALESCE(${J('assignedCenter')}, ${J('warehouseId')}, 'main') AS wh, COUNT(*) AS tickets FROM docs WHERE parent = 'tickets' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ? GROUP BY wh`, args: [a, b] },
  ]);
  const out = {};
  const row = (wh) => (out[wh] ||= { warehouseId: wh, invoices: 0, revenue: 0, unpaid: 0, cost: 0, missingCost: 0, expenses: 0, tickets: 0 });
  sales.rows.forEach((r) => Object.assign(row(r.wh), { invoices: r.invoices, revenue: r.revenue, unpaid: r.unpaid }));
  cogs.rows.forEach((r) => Object.assign(row(r.wh), { cost: r.cost, missingCost: r.missingCost }));
  exp.rows.forEach((r) => { row(r.wh).expenses = r.expenses; });
  tick.rows.forEach((r) => { row(r.wh).tickets = r.tickets; });
  return Object.values(out).map((r) => ({ ...r, gross: r.revenue - r.cost, net: r.revenue - r.cost - r.expenses }));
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
export async function commissions(c, { from, to } = {}) {
  const r = range(from, to); const [a, b] = r;
  const isoA = new Date(r.ms[0]).toISOString(); const isoB = new Date(r.ms[1]).toISOString();
  const { rows } = await c.execute(`
    SELECT ${J('assignedTechnician')} AS tech, COUNT(*) AS tickets, TOTAL(${num('totalCost')}) AS total, TOTAL(${num('totalPaid')}) AS paid
    FROM docs WHERE parent = 'tickets' AND ${J('assignedTechnician')} IS NOT NULL AND ${J('assignedTechnician')} != ''
      AND ${J('status')} IN ('delivered_to_customer', 'closed')
      AND ((${J('deliveredAt')} >= ? AND ${J('deliveredAt')} < ?) OR (${J('deliveredAt')} IS NULL AND ${J('updatedAt')} >= ? AND ${J('updatedAt')} < ?))
    GROUP BY tech ORDER BY total DESC`, [isoA, isoB, a, b]);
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
export async function dailyStats(c, { day } = {}) {
  const d = day || cairoDay();
  const [a, b] = range(d, d);
  const [s, t, done, e] = await c.batch([
    { sql: `SELECT COUNT(*) AS n, TOTAL(COALESCE(${J('finalTotal')}, ${J('total')}, 0)) AS sum FROM docs WHERE parent = 'transactions' AND ${J('type')} = 'sell' AND ${J('timestamp')} >= ? AND ${J('timestamp')} < ?`, args: [a, b] },
    { sql: `SELECT COUNT(*) AS n FROM docs WHERE parent = 'tickets' AND ${J('createdAt')} >= ? AND ${J('createdAt')} < ?`, args: [a, b] },
    { sql: `SELECT COUNT(*) AS n FROM docs WHERE parent = 'tickets' AND ${J('status')} = 'delivered_to_customer' AND ${J('updatedAt')} >= ? AND ${J('updatedAt')} < ?`, args: [a, b] },
    { sql: `SELECT TOTAL(${num('amount')}) AS sum FROM docs WHERE parent = 'expenses' AND ${J('date')} >= ? AND ${J('date')} < ?`, args: [a, b] },
  ]);
  const { rows: low } = await c.execute(`SELECT COUNT(*) AS n FROM docs WHERE parent = 'inventory' AND COALESCE(${J('isDeleted')}, 0) = 0 AND CAST(${J('quantity')} AS REAL) <= COALESCE(CAST(${J('minStock')} AS REAL), 2)`);
  return { day: d, invoices: s.rows[0].n, sales: s.rows[0].sum, newTickets: t.rows[0].n, delivered: done.rows[0].n, expenses: e.rows[0].sum, lowStock: low[0].n };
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
  const words = normAr(text).split(' ').filter(Boolean).slice(0, 6);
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
