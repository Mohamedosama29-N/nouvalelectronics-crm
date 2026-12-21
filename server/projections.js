// 🗃️ جداول حقيقية بأعمدة للتقارير (sales_facts / ticket_facts) جنب جدول المستندات.
// (جوه الـ trigger: مسح ثم إضافة — «INSERT OR REPLACE» بيتلغي لو الحفظ الأصلي upsert)
// بتتحدّث لوحدها بـ TRIGGERS جوه SQLite نفسه — يعني أي كتابة من أي مكان (حفظ عادي، استيراد،
// استرجاع نسخة، إصلاح الدفعات) بتحدّثها في نفس العملية (يا الكل يتحفظ يا ولا حاجة).
// التقارير بتقرا من الجداول دي بأعمدة مفهرسة بدل ما تفك JSON كل مستند في كل تقرير.
const X = (f) => `json_extract(NEW.data, '$.${f}')`;
const R = (f) => `CAST(${X(f)} AS REAL)`;

const SALES_COLS = `id, wh, ts, type, total, tax, paid, remaining, cost, missing_cost, phone`;
const salesVals = `NEW.id, COALESCE(${X('warehouseId')}, 'main'), ${X('timestamp')}, COALESCE(${X('type')}, 'sell'),
  COALESCE(${R('finalTotal')}, ${R('total')}, 0), COALESCE(${R('taxAmount')}, 0), COALESCE(${R('totalPaid')}, 0), COALESCE(${R('remaining')}, 0),
  (SELECT TOTAL(CASE WHEN json_extract(i.value, '$.isService') = 1 OR json_extract(i.value, '$.underWarranty') = 1 THEN 0
          ELSE COALESCE(CAST(json_extract(i.value, '$.cost') AS REAL), 0) * COALESCE(CAST(json_extract(i.value, '$.quantity') AS REAL), 1) END)
     FROM json_each(NEW.data, '$.items') i),
  (SELECT COUNT(*) FROM json_each(NEW.data, '$.items') i WHERE COALESCE(json_extract(i.value, '$.isService'), 0) != 1
          AND COALESCE(json_extract(i.value, '$.underWarranty'), 0) != 1 AND json_extract(i.value, '$.cost') IS NULL),
  ${X('phone')}`;

const TICKET_COLS = `id, center, status, created, updated, grand_total, paid, tax, technician, mcenter, deleted`;
const ticketVals = `NEW.id, COALESCE(${X('assignedCenter')}, ${X('warehouseId')}, 'main'), ${X('status')}, ${X('createdAt')}, ${X('updatedAt')},
  COALESCE(${R('grandTotal')}, ${R('totalCost')}, 0), COALESCE(${R('totalPaid')}, 0), COALESCE(${R('taxAmount')}, 0),
  ${X('assignedTechnician')}, ${X('assignedMaintenanceCenter')}, COALESCE(${X('isDeleted')}, 0)`;

export const PROJ_VERSION = '1';
export const PROJECTION_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sales_facts (id TEXT PRIMARY KEY, wh TEXT, ts TEXT, type TEXT, total REAL, tax REAL, paid REAL, remaining REAL, cost REAL, missing_cost INTEGER, phone TEXT)`,
  'CREATE INDEX IF NOT EXISTS sales_facts_ts ON sales_facts(type, ts, wh)',
  `CREATE TABLE IF NOT EXISTS ticket_facts (id TEXT PRIMARY KEY, center TEXT, status TEXT, created TEXT, updated TEXT, grand_total REAL, paid REAL, tax REAL, technician TEXT, mcenter TEXT, deleted INTEGER)`,
  'CREATE INDEX IF NOT EXISTS ticket_facts_created ON ticket_facts(created, center)',
  'CREATE INDEX IF NOT EXISTS ticket_facts_status ON ticket_facts(status, updated)',
  `CREATE TRIGGER IF NOT EXISTS sales_facts_ins AFTER INSERT ON docs WHEN NEW.parent = 'transactions' BEGIN
     DELETE FROM sales_facts WHERE id = NEW.id; INSERT INTO sales_facts (${SALES_COLS}) VALUES (${salesVals}); END`,
  `CREATE TRIGGER IF NOT EXISTS sales_facts_upd AFTER UPDATE OF data ON docs WHEN NEW.parent = 'transactions' BEGIN
     DELETE FROM sales_facts WHERE id = NEW.id; INSERT INTO sales_facts (${SALES_COLS}) VALUES (${salesVals}); END`,
  `CREATE TRIGGER IF NOT EXISTS sales_facts_del AFTER DELETE ON docs WHEN OLD.parent = 'transactions' BEGIN
     DELETE FROM sales_facts WHERE id = OLD.id; END`,
  `CREATE TRIGGER IF NOT EXISTS ticket_facts_ins AFTER INSERT ON docs WHEN NEW.parent = 'tickets' BEGIN
     DELETE FROM ticket_facts WHERE id = NEW.id; INSERT INTO ticket_facts (${TICKET_COLS}) VALUES (${ticketVals}); END`,
  `CREATE TRIGGER IF NOT EXISTS ticket_facts_upd AFTER UPDATE OF data ON docs WHEN NEW.parent = 'tickets' BEGIN
     DELETE FROM ticket_facts WHERE id = NEW.id; INSERT INTO ticket_facts (${TICKET_COLS}) VALUES (${ticketVals}); END`,
  `CREATE TRIGGER IF NOT EXISTS ticket_facts_del AFTER DELETE ON docs WHEN OLD.parent = 'tickets' BEGIN
     DELETE FROM ticket_facts WHERE id = OLD.id; END`,
];

/** أول مرة (أو لما شكل الجداول يتغيّر): ملء الجداول من المستندات الموجودة */
export async function backfillProjections(conn) {
  const { rows } = await conn.execute("SELECT v FROM meta WHERE k = 'proj_v'", []);
  if (rows[0]?.v === PROJ_VERSION) return false;
  const sel = (vals) => vals.replace(/NEW\./g, 'docs.');
  // شكل الجداول اتغيّر؟ نعيد إنشاء الـ triggers بالشكل الجديد
  const triggers = PROJECTION_SCHEMA.filter((q) => q.startsWith('CREATE TRIGGER'));
  const names = triggers.map((q) => /TRIGGER IF NOT EXISTS (\w+)/.exec(q)[1]);
  await conn.batch([...names.map((n) => ({ sql: `DROP TRIGGER IF EXISTS ${n}`, args: [] })), ...triggers.map((q) => ({ sql: q, args: [] }))]);
  await conn.batch([
    { sql: 'DELETE FROM sales_facts', args: [] },
    { sql: `INSERT OR REPLACE INTO sales_facts (${SALES_COLS}) SELECT ${sel(salesVals)} FROM docs WHERE parent = 'transactions'`, args: [] },
    { sql: 'DELETE FROM ticket_facts', args: [] },
    { sql: `INSERT OR REPLACE INTO ticket_facts (${TICKET_COLS}) SELECT ${sel(ticketVals)} FROM docs WHERE parent = 'tickets'`, args: [] },
    { sql: "INSERT OR REPLACE INTO meta (k, v) VALUES ('proj_v', ?)", args: [PROJ_VERSION] },
  ]);
  return true;
}
