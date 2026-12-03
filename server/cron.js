// ⏰ المهام اليومية (Vercel Cron — مرة كل يوم الساعة 3 الفجر بتوقيت مصر):
//  1) نسخة احتياطية كاملة جوه Turso (آخر 14 يوم)
//  2) ملخص امبارح على الإيميل (لو settings.emailWebhookUrl و dailyReportRecipients متضبطين — زي الأول)
import { ensureSchema, readDoc } from './dbCore.js';
import { connection } from './handler.js';
import { cairoDay, runBackup } from './backup.js';
import { decodeValue, tsFromMillis } from '../src/firebase/turso/wire.js';

const plain = (raw) => decodeValue(raw, { ts: (s) => new Date(s * 1000), geo: (a, b) => [a, b], ref: (p) => p, bytes: (b) => b });

// بداية يوم بتوقيت القاهرة (بالمللي ثانية)
export function cairoDayStartMs(dayStr) {
  const guess = Date.parse(`${dayStr}T00:00:00Z`);
  for (const off of [2, 3]) { const t = guess - off * 3600000; if (cairoDay(new Date(t)) === dayStr && cairoDay(new Date(t - 1)) !== dayStr) return t; }
  return guess - 2 * 3600000;
}

export async function dailySummary(conn, now = new Date()) {
  const settings = plain((await readDoc(conn, 'settings/general')) || {});
  const recipients = settings.dailyReportRecipients || [];
  if (!settings.emailWebhookUrl || !recipients.length) return { skipped: 'no-webhook' };
  const today = cairoDay(now);
  const end = cairoDayStartMs(today);
  const start = cairoDayStartMs(cairoDay(new Date(end - 3600000)));
  const [{ rows: s }, { rows: t }] = await conn.batch([
    { sql: "SELECT COUNT(*) AS n, TOTAL(COALESCE(json_extract(data,'$.finalTotal'), json_extract(data,'$.total'), 0)) AS sum FROM docs WHERE parent = 'transactions' AND json_extract(data,'$.type') = 'sell' AND json_extract(data,'$.timestamp') >= ? AND json_extract(data,'$.timestamp') < ?", args: [tsFromMillis(start), tsFromMillis(end)] },
    { sql: "SELECT COUNT(*) AS n FROM docs WHERE parent = 'tickets' AND json_extract(data,'$.createdAt') >= ? AND json_extract(data,'$.createdAt') < ?", args: [tsFromMillis(start), tsFromMillis(end)] },
  ]);
  const label = new Date(start + 12 * 3600000).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'long', day: 'numeric' });
  const body = `<h2>ملخص يوم ${label}</h2><p>عدد الفواتير: ${s[0].n}</p><p>إجمالي المبيعات: ${Math.round(s[0].sum).toLocaleString('en-US')} ج</p><p>تذاكر صيانة جديدة: ${t[0].n}</p>`;
  await Promise.all(recipients.map((to) => fetch(settings.emailWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, subject: `الملخص اليومي - ${label}`, body }) }).catch(() => null)));
  return { sent: recipients.length };
}

export async function runDailyJobs(env = process.env) {
  const c = await connection(env);
  await ensureSchema(c);
  const out = {};
  try { out.backup = await runBackup(c); } catch (e) { out.backup = { error: String(e?.message || e) }; }
  try { out.summary = await dailySummary(c); } catch (e) { out.summary = { error: String(e?.message || e) }; }
  return out;
}
