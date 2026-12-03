// 🔔 إشعارات الموبايل (Firebase Cloud Messaging) من السيرفر — بدل Cloud Functions.
// محتاج متغير FIREBASE_SERVICE_ACCOUNT على Vercel (محتوى ملف serviceAccount.json كله).
// لو مش موجود، الإشعارات بتتخطى بهدوء ومفيش أي حاجة بتقف.
import { createSign } from 'node:crypto';
import { findDocs, readDoc } from './dbCore.js';
import { decodeValue } from '../src/firebase/turso/wire.js';

let tokenCache = null;
function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
async function accessToken(sa) {
  if (tokenCache && tokenCache.exp - 120000 > Date.now()) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!r.ok) throw new Error(`google token ${r.status}`);
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

export async function sendPush(conn, { employeeIds = [], roles = [], title, body, data = {} }) {
  const sa = serviceAccount();
  if (!sa) return { sent: 0, skipped: 'no-service-account' };
  const ids = new Set(employeeIds);
  for (const role of roles) (await findDocs(conn, 'employees', { role }, 200)).forEach((d) => { if (!d.data.isDisabled) ids.add(d.id); });
  const tokens = [];
  for (const id of ids) {
    const t = await readDoc(conn, `fcm_tokens/${id}`);
    if (t?.tokens) tokens.push(...Object.keys(t.tokens));
  }
  if (!tokens.length) return { sent: 0 };
  const at = await accessToken(sa);
  const strData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
  let sent = 0;
  await Promise.all([...new Set(tokens)].slice(0, 200).map(async (token) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title, body }, data: strData } }),
    }).catch(() => null);
    if (r?.ok) sent += 1;
  }));
  return { sent };
}

const plain = (v) => decodeValue(v, { ts: (s) => new Date(s * 1000), geo: (a, b) => [a, b], ref: (p) => p, bytes: (b) => b });

/** أحداث بعد الحفظ: تذكرة جديدة / صنف نزل لحد الطلب (نفس اللي كان في Cloud Functions) */
export async function handleEvents(conn, events) {
  if (!serviceAccount()) return;
  for (const ev of events) {
    const id = ev.path.split('/')[1];
    if (ev.type === 'new_ticket') {
      const t = plain(ev.after);
      await sendPush(conn, { roles: ['admin', 'call_center'], title: '🎫 تذكرة جديدة', body: `تذكرة جديدة رقم ${t.ticketNumber || id} - ${t.customerName || ''}`, data: { type: 'new_ticket', ticketId: id } });
    } else if (ev.type === 'inventory_update') {
      const a = plain(ev.after); const b = plain(ev.before);
      const min = a.minStock ?? 2;
      if ((b.quantity ?? 0) > min && (a.quantity ?? 0) <= min) {
        await sendPush(conn, { roles: ['admin'], title: '⚠️ نفاذ مخزون', body: `الصنف "${a.name}" وصل لحد الطلب (${a.quantity} متبقي)`, data: { type: 'low_stock', itemId: id } });
      }
    }
  }
}
