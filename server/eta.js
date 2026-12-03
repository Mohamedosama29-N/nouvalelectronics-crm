// 🧾 الفاتورة الإلكترونية (ETA) — نفس منطق Cloud Function القديمة، شغال على Vercel.
// المتغيرات على Vercel (سرية): ETA_CLIENT_ID و ETA_CLIENT_SECRET و ETA_ENV (preprod أو production)
import { commit, DbError, readDoc } from './dbCore.js';
import { decodeValue, encodeValue } from '../src/firebase/turso/wire.js';
import { buildETADocument } from './etaDocument.js';

const TOKEN_URLS = { preprod: 'https://id.preprod.eta.gov.eg/connect/token', production: 'https://id.eta.gov.eg/connect/token' };
const SUBMIT_URLS = { preprod: 'https://api.preprod.invoicing.eta.gov.eg/api/v1.0/documentsubmissions', production: 'https://api.invoicing.eta.gov.eg/api/v1.0/documentsubmissions' };
let cached = null;

async function etaToken(env) {
  if (cached && cached.exp - 120000 > Date.now()) return cached.token;
  const r = await fetch(TOKEN_URLS[env.ETA_ENV || 'preprod'], {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.ETA_CLIENT_ID, client_secret: env.ETA_CLIENT_SECRET }),
  });
  if (!r.ok) throw new Error(`فشل الحصول على توكن ETA (${r.status}): ${await r.text().catch(() => '')}`);
  const j = await r.json();
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

// القيم المخزنة → زي اللي كانت Firestore بترجّعه (التواريخ فيها toDate)
const asAdmin = (raw) => decodeValue(raw, { ts: (s, n) => { const d = new Date(s * 1000 + Math.floor(n / 1e6)); return { toDate: () => d, seconds: s }; }, geo: (a, b) => ({ latitude: a, longitude: b }), ref: (p) => p, bytes: (b) => b });

export async function submitInvoiceToETA(conn, invoiceId, env) {
  if (!invoiceId) throw new DbError('invalid-argument', 'invoiceId مطلوب');
  if (!env.ETA_CLIENT_ID || !env.ETA_CLIENT_SECRET) throw new DbError('failed-precondition', 'مفاتيح ETA (ETA_CLIENT_ID / ETA_CLIENT_SECRET) مش متضبطة على Vercel');
  const raw = await readDoc(conn, `transactions/${invoiceId}`);
  if (!raw) throw new DbError('not-found', 'الفاتورة غير موجودة');
  const invoice = asAdmin(raw);
  const settings = asAdmin((await readDoc(conn, 'settings/general')) || {});
  const path = `einvoices/${invoiceId}`;
  const save = (data) => commit(conn, { writes: [{ type: 'set', merge: true, path, data: encodeValue({ invoiceId, ...data, updatedAt: { __sentinel: { op: 'serverTimestamp' } } }) }] });
  try {
    await save({ status: 'building' });
    const document = buildETADocument(invoice, { issuerInfo: settings.eta?.issuerInfo, branchInfo: settings.eta?.branchInfo });
    const token = await etaToken(env);
    await save({ status: 'submitted' });
    const r = await fetch(SUBMIT_URLS[env.ETA_ENV || 'preprod'], {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ documents: [document] }),
    });
    const result = await r.json().catch(() => null);
    if (r.status !== 202 && !r.ok) throw new Error(`فشل إرسال الفاتورة لـ ETA (${r.status}): ${JSON.stringify(result)}`);
    await save({ status: 'pending_clearance', submissionUUID: result?.submissionUUID || null, rawResponse: result });
    return { success: true, submissionUUID: result?.submissionUUID || null };
  } catch (e) {
    await save({ status: 'failed', error: String(e?.message || e) }).catch(() => {});
    throw new DbError('internal', `فشل إرسال الفاتورة: ${e?.message || e}`);
  }
}
