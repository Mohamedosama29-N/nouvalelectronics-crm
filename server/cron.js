// ⏰ المهام اليومية (Vercel Cron — مرة كل يوم الساعة 3 الفجر بتوقيت مصر):
//  1) نسخة احتياطية كاملة جوه Turso (آخر 14 يوم)
//  2) ملخص امبارح على الإيميل (لو settings.emailWebhookUrl و dailyReportRecipients متضبطين — زي الأول)
import { commit, ensureSchema, readDoc } from './dbCore.js';
import { dailyStats } from './reports.js';
import { repairTicketPayments } from './repairs.js';
import { connection } from './handler.js';
import { cairoDay, cairoDayStartMs, copySnapshotOffsite, runBackup } from './backup.js';
export { cairoDayStartMs };
import { decodeValue } from '../src/firebase/turso/wire.js';

const plain = (raw) => decodeValue(raw, { ts: (s) => new Date(s * 1000), geo: (a, b) => [a, b], ref: (p) => p, bytes: (b) => b });

export async function dailySummary(conn, now = new Date()) {
  const settings = plain((await readDoc(conn, 'settings/general')) || {});
  const recipients = settings.dailyReportRecipients || [];
  if (!settings.emailWebhookUrl || !recipients.length) return { skipped: 'no-webhook' };
  const today = cairoDay(now);
  const end = cairoDayStartMs(today);
  const start = cairoDayStartMs(cairoDay(new Date(end - 3600000)));
  // 🛠️ الملخص كان فيه المبيعات بس — دلوقتي نفس أرقام «ملخص اليوم» (ومعاها فلوس الصيانة والمصروفات)
  const d = await dailyStats(conn, { day: cairoDay(new Date(end - 3600000)) });
  const label = new Date(start + 12 * 3600000).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'long', day: 'numeric' });
  const f = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
  const body = `<h2>ملخص يوم ${label}</h2><p>عدد الفواتير: ${d.invoices}</p><p>إجمالي المبيعات: ${f(d.sales)} ج</p><p>فلوس الصيانة المقبوضة: ${f(d.maintenance)} ج</p><p>المصروفات: ${f(d.expenses)} ج</p><p>تذاكر صيانة جديدة: ${d.newTickets}</p><p>أجهزة اتسلمت: ${d.delivered}</p>`;
  await Promise.all(recipients.map((to) => fetch(settings.emailWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, subject: `الملخص اليومي - ${label}`, body }) }).catch(() => null)));
  return { sent: recipients.length };
}

export async function runDailyJobs(env = process.env) {
  const c = await connection(env);
  await ensureSchema(c);
  const out = {};
  try { out.backup = await runBackup(c); } catch (e) { out.backup = { error: String(e?.message || e) }; }
  try { if (out.backup?.day) out.offsite = await copySnapshotOffsite(c, out.backup.day, env); } catch (e) { out.offsite = { error: String(e?.message || e) }; }
  try { out.summary = await dailySummary(c); } catch (e) { out.summary = { error: String(e?.message || e) }; }
  try { out.ticketPayments = await repairTicketPayments(c); } catch (e) { out.ticketPayments = { error: String(e?.message || e) }; }
  try { out.passwords = await upgradeStoredPasswords(c); } catch (e) { out.passwords = { error: String(e?.message || e) }; }
  return out;
}

/** 🛡️ أي باسورد لسه متخزن بتجزئة SHA القديمة بيتحوّل لـ scrypt (من غير ما نحتاج الباسورد نفسه) */
export async function upgradeStoredPasswords(conn) {
  const { rows } = await conn.execute("SELECT path FROM docs WHERE parent = 'employees' AND length(json_extract(data, '$.pass')) = 64");
  if (!rows.length) return { upgraded: 0 };
  // الكتابة بتعدي على commit، وcommit نفسه بيلف أي تجزئة قديمة بـ scrypt
  for (const r of rows) {
    const cur = await readDoc(conn, r.path);
    if (cur?.pass) await commit(conn, { writes: [{ type: 'update', path: r.path, data: { pass: cur.pass } }] });
  }
  return { upgraded: rows.length };
}
