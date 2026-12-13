// 💾 نسخة احتياطية تلقائية كل يوم جوه Turso (جدول snapshots)، بنحتفظ بآخر 14 يوم.
// بتغطي كل الـ collections (مش قايمة ثابتة)، وفيها كل الحقول (حتى باسوردات الموظفين المتشفّرة)،
// فالاسترجاع منها كامل. وكمان تتنزّل كملف بنفس صيغة النسخة اليدوية.
import { gzipSync, gunzipSync } from 'node:zlib';
import { decodeValue } from '../src/firebase/turso/wire.js';

const KEEP_DAYS = 14;
const PART_DOCS = 3000;

export const cairoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// بداية يوم بتوقيت القاهرة (بالمللي ثانية)
export function cairoDayStartMs(dayStr) {
  const guess = Date.parse(`${dayStr}T00:00:00Z`);
  for (const off of [2, 3]) { const t = guess - off * 3600000; if (cairoDay(new Date(t)) === dayStr && cairoDay(new Date(t - 1)) !== dayStr) return t; }
  return guess - 2 * 3600000;
}

export async function runBackup(conn, { day = cairoDay() } = {}) {
  const started = Date.now();
  const { rows: parents } = await conn.execute('SELECT parent, COUNT(*) AS n FROM docs GROUP BY parent');
  await conn.execute('DELETE FROM snapshots WHERE day = ?', [day]);
  let total = 0;
  for (const { parent } of parents) {
    let last = ''; let part = 0;
    for (;;) {
      const { rows } = await conn.execute('SELECT path, id, data, created_at, updated_at FROM docs WHERE parent = ? AND id > ? ORDER BY id LIMIT ?', [parent, last, PART_DOCS]);
      if (!rows.length) break;
      const gz = gzipSync(Buffer.from(JSON.stringify(rows.map((r) => [r.path, r.data, r.created_at, r.updated_at])))).toString('base64');
      await conn.execute('INSERT INTO snapshots (day, coll, part, n, gz, at) VALUES (?, ?, ?, ?, ?, ?)', [day, parent, part, rows.length, gz, Date.now()]);
      total += rows.length; part += 1; last = rows[rows.length - 1].id;
      if (rows.length < PART_DOCS) break;
    }
  }
  const { rows: days } = await conn.execute('SELECT DISTINCT day FROM snapshots ORDER BY day DESC');
  for (const d of days.slice(KEEP_DAYS)) await conn.execute('DELETE FROM snapshots WHERE day = ?', [d.day]);
  return { day, collections: parents.length, docs: total, ms: Date.now() - started };
}

export async function listSnapshots(conn) {
  const { rows } = await conn.execute('SELECT day, COUNT(DISTINCT coll) AS colls, SUM(n) AS docs, MAX(at) AS at, SUM(LENGTH(gz)) AS bytes FROM snapshots GROUP BY day ORDER BY day DESC');
  return rows;
}

async function readParts(conn, day, coll) {
  const { rows } = await conn.execute('SELECT gz FROM snapshots WHERE day = ? AND coll = ? ORDER BY part', [day, coll]);
  return rows.flatMap((r) => JSON.parse(gunzipSync(Buffer.from(r.gz, 'base64')).toString('utf8')));
}

// صيغة ملف النسخة اليدوية (fullBackup.js): التواريخ { __ts: ISO }
const toBackupFormat = (raw) => decodeValue(raw, {
  ts: (s, n) => ({ __ts: new Date(s * 1000 + Math.floor(n / 1e6)).toISOString() }),
  geo: (a, b) => ({ __geo: [a, b] }), ref: (p) => p, bytes: (b) => b,
});

/** collection واحدة من نسخة يوم معين، بصيغة الملف (للتنزيل) */
export async function snapshotAsFile(conn, day, coll) {
  const rows = await readParts(conn, day, coll);
  return rows.map(([path, data]) => ({ __id: path.split('/').pop(), ...toBackupFormat(JSON.parse(data)) }));
}

export async function snapshotCollections(conn, day) {
  const { rows } = await conn.execute('SELECT coll, SUM(n) AS n FROM snapshots WHERE day = ? GROUP BY coll ORDER BY coll', [day]);
  return rows;
}

/**
 * استرجاع من نسخة يوم معين (للأدمن). mode:
 *   'missing'  يرجّع المستندات اللي اتمسحت بس (مابيلمسش أي حاجة موجودة) — الآمن
 *   'overwrite' يرجّع المستندات زي ما كانت في النسخة (اللي اتعدّل بعدها بيرجع لقيمته القديمة)
 */
export async function restoreSnapshot(conn, { day, collections = [], mode = 'missing' }, commitFn) {
  const out = {};
  for (const coll of collections) {
    const rows = await readParts(conn, day, coll);
    let restored = 0;
    for (let i = 0; i < rows.length; i += 400) {
      const chunk = rows.slice(i, i + 400);
      let writes = chunk.map(([path, data]) => ({ type: 'set', path, data: JSON.parse(data) }));
      if (mode === 'missing') {
        const paths = chunk.map((r) => r[0]);
        const { rows: have } = await conn.execute(`SELECT path FROM docs WHERE path IN (${paths.map(() => '?').join(',')})`, paths);
        const exists = new Set(have.map((h) => h.path));
        writes = writes.filter((w) => !exists.has(w.path));
      }
      if (writes.length) { await commitFn(writes); restored += writes.length; }
    }
    out[coll] = restored;
  }
  return out;
}

/**
 * 🆕 نسخة برّه قاعدة البيانات الأساسية: النسخ اليومية كانت جوه نفس الداتا بيز — لو اتمسحت أو اتقفلت
 * (أو حد معاه التوكن مسح كل حاجة) النسخ بتروح معاها. لو اتضبط BACKUP_TURSO_URL + BACKUP_TURSO_TOKEN
 * (داتا بيز Turso تانية مجانية)، نسخة النهارده بتتنسخ هناك كمان وبنحتفظ بآخر 30 يوم.
 */
export async function copySnapshotOffsite(conn, day, env = process.env, makeClient = null) {
  if (!env.BACKUP_TURSO_URL || !env.BACKUP_TURSO_TOKEN) return { skipped: 'no-offsite-db' };
  const { createTursoClient } = await import('./turso.js');
  const dst = makeClient ? makeClient() : createTursoClient({ url: env.BACKUP_TURSO_URL, authToken: env.BACKUP_TURSO_TOKEN });
  await dst.execute('CREATE TABLE IF NOT EXISTS snapshots (day TEXT NOT NULL, coll TEXT NOT NULL, part INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL, gz TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (day, coll, part))');
  await dst.execute('DELETE FROM snapshots WHERE day = ?', [day]);
  const { rows: keys } = await conn.execute('SELECT coll, part FROM snapshots WHERE day = ? ORDER BY coll, part', [day]);
  let parts = 0;
  for (const k of keys) {
    const { rows } = await conn.execute('SELECT day, coll, part, n, gz, at FROM snapshots WHERE day = ? AND coll = ? AND part = ?', [day, k.coll, k.part]);
    const r = rows[0];
    if (!r) continue;
    await dst.execute('INSERT INTO snapshots (day, coll, part, n, gz, at) VALUES (?, ?, ?, ?, ?, ?)', [r.day, r.coll, r.part, r.n, r.gz, r.at]);
    parts += 1;
  }
  const { rows: days } = await dst.execute('SELECT DISTINCT day FROM snapshots ORDER BY day DESC');
  for (const d of days.slice(30)) await dst.execute('DELETE FROM snapshots WHERE day = ?', [d.day]);
  return { day, parts };
}
