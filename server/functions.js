// ⚙️ وظايف السيرفر (بدل Firebase Cloud Functions): POST /api/fn  { name, data }
// الدخول، الباسورد، التحقق بخطوتين، الفاتورة الإلكترونية ETA، النسخ الاحتياطية، سجل التعديلات.
import { viewWarehouseOf } from '../src/utils/branch.js';
import { createHash, randomBytes } from 'node:crypto';
import { commit, DbError, ensureSchema, findDocs, kvDel, kvGet, kvSet, readDoc } from './dbCore.js';
import { connection, fail, ok, sessionEmployee } from './handler.js';
import { forgetEmployee, loadEmployee } from './rules.js';
import { hashPassword, newTotpSecret, signSession, totpUri, verifyPassword, verifyTotp } from './session.js';
import { decodeValue, encodeValue } from '../src/firebase/turso/wire.js';
import { listSnapshots, restoreSnapshot, runBackup, snapshotAsFile, snapshotCollections } from './backup.js';
import { submitInvoiceToETA } from './eta.js';
import { repairTicketPayments } from './repairs.js';
import { branchReport, commissions, dailyStats, deadStock, itemMovementDocs, maintenanceRevenue, priceLog, warrantyLookup } from './reports.js';

const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const normEmail = (e) => String(e || '').trim().toLowerCase();
const err = (code, msg) => new DbError(code, msg);
const NOW = { __op: 'serverTimestamp' };

// مستند الموظف → شكل اللي الشاشات بتستخدمه (من غير أي سر)
const plain = (raw) => decodeValue(raw, { ts: (s, n) => new Date(s * 1000 + Math.floor(n / 1e6)).toISOString(), geo: (a, b) => ({ latitude: a, longitude: b }), ref: (p) => p, bytes: (b) => b });
function publicUser(id, raw) {
  const d = plain(raw);
  delete d.pass; delete d.totpSecret; delete d.totpPending;
  return { id, ...d, permissions: d.permissions || {} };
}

const systemWrite = (c, writes, actor) => commit(c, { writes }, actor ? { actor } : {});
const updateEmp = (c, id, data, actor) => systemWrite(c, [{ type: 'update', path: `employees/${id}`, data: encodeValue(data) }], actor).then(() => forgetEmployee(id));

async function findEmployeeByEmail(c, email) {
  const list = await findDocs(c, 'employees', { email }, 2);
  if (list.length > 1) throw err('failed-precondition', 'فيه أكتر من حساب مسجل بنفس البريد الإلكتروني - تواصل مع مدير النظام لتصحيح المشكلة.');
  return list[0] || null;
}

// 🩹 قبل تقارير الفلوس: إصلاح دفعات التذاكر اللي اتخزنت كنص ملزوق (مرة كل 10 دقايق بالكتير)
let lastHeal = 0;
async function healPayments(c) {
  if (Date.now() - lastHeal < 600000) return;
  lastHeal = Date.now();
  try { await repairTicketPayments(c); } catch (e) { console.error('[repairTicketPayments]', e); lastHeal = 0; }
}

const scopeWh = (emp) => (emp?.role === 'admin' || emp?.permissions?.viewAllWarehouses ? null : viewWarehouseOf(emp));

function cairoWorkHours(emp, now = new Date()) {
  const from = emp?.limits?.workFrom; const to = emp?.limits?.workTo;
  if (!emp || emp.role === 'admin' || !from || !to) return { ok: true };
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const h = Number(parts.find((x) => x.type === 'hour')?.value || 0); const mi = Number(parts.find((x) => x.type === 'minute')?.value || 0);
  const m = (t) => { const [hh, mm] = String(t).split(':').map(Number); return hh * 60 + (mm || 0); };
  const cur = h * 60 + mi; const a = m(from); const b = m(to);
  return { ok: a <= b ? cur >= a && cur <= b : cur >= a || cur <= b, from, to };
}

function safeBaseUrl(raw, env = {}) {
  if (env.APP_URL) return String(env.APP_URL);
  let u; try { u = new URL(raw); } catch { return ''; }
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const host = u.hostname;
  const okHost = allowed.length ? allowed.some((o) => { try { return new URL(o).hostname === host; } catch { return o === host; } })
    : (env.VERCEL_URL && host === String(env.VERCEL_URL).replace(/^https?:\/\//, '')) || (env.VERCEL_PROJECT_PRODUCTION_URL && host === String(env.VERCEL_PROJECT_PRODUCTION_URL).replace(/^https?:\/\//, ''));
  return okHost && /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}` : '';
}

// ------------------------------------------------------------------ الوظايف العامة (من غير دخول)
const PUBLIC = {
  async customLogin(c, data, env) {
    const email = normEmail(data?.email);
    const password = String(data?.password ?? '');
    if (!email || !password) throw err('invalid-argument', 'البريد وكلمة المرور مطلوبين');
    const tk = `throttle:${sha(email)}`;
    const th = (await kvGet(c, tk)) || { attempts: 0, lockedUntil: 0 };
    if (th.lockedUntil > Date.now()) throw err('resource-exhausted', `تم قفل الحساب مؤقتاً بسبب كثرة المحاولات. حاول بعد ${Math.ceil((th.lockedUntil - Date.now()) / 60000)} دقيقة تقريباً`);
    const failLogin = async (msg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة') => {
      const attempts = th.attempts + 1;
      await kvSet(c, tk, { attempts, lockedUntil: attempts >= MAX_ATTEMPTS ? Date.now() + LOCK_MS : 0 }, 24 * 3600000);
      throw err('unauthenticated', msg);
    };
    const doc = await findEmployeeByEmail(c, email);
    if (!doc) return failLogin();
    const { valid, upgraded } = verifyPassword(password, doc.data.pass);
    if (!valid) return failLogin();
    if (doc.data.isDisabled) throw err('permission-denied', 'هذا الحساب موقوف من قبل الإدارة.');
    // 🛠️ مواعيد الدخول كانت بتتشيّك في المتصفح بعد ما الجلسة تتعمل (وبساعة الجهاز) — دلوقتي على السيرفر بتوقيت القاهرة
    const wh = cairoWorkHours(doc.data);
    if (!wh.ok) throw err('permission-denied', `مسموح لك تدخل من ${wh.from} لـ ${wh.to} بس.`);
    if (doc.data.totpEnabled && normEmail(env.TOTP_BYPASS_EMAIL) !== email) { // TOTP_BYPASS_EMAIL: طوارئ لو الأدمن ضيّع موبايله
      if (!data?.otp) return { needOtp: true };
      if (!verifyTotp(doc.data.totpSecret, data.otp)) return failLogin('كود التحقق غلط أو انتهى. افتح تطبيق Authenticator وجرّب الكود الجديد.');
    }
    await kvDel(c, tk);
    await updateEmp(c, doc.id, { lastLogin: NOW, ...(upgraded ? { pass: hashPassword(password) } : {}) });
    const session = signSession({ sub: doc.id, role: doc.data.role || 'employee' }, env);
    return { session, user: publicUser(doc.id, (await readDoc(c, doc.path)) || doc.data) };
  },

  async requestPasswordReset(c, data, env = {}) {
    const email = normEmail(data?.email);
    // 🛡️ الرابط اللي في الإيميل كان بيتبني من عنوان جاي من المتصفح: أي حد يقدر يطلب استعادة لإيميل موظف
    // بعنوان موقعه هو، والموظف لما يدوس على الرابط التوكن يروح للموقع ده. دلوقتي: APP_URL من الإعدادات،
    // أو العنوان المبعوت بس لو نفس الدومين المسموح (ALLOWED_ORIGINS).
    const baseUrl = safeBaseUrl(String(data?.baseUrl || ''), env);
    if (!email) throw err('invalid-argument', 'البريد مطلوب');
    const doc = await findEmployeeByEmail(c, email).catch(() => null);
    if (!doc) return { success: true }; // نفس الرد دايماً عشان محدش يكتشف الإيميلات المسجلة
    const rk = `resetcount:${sha(email)}`;
    const n = (await kvGet(c, rk)) || 0;
    if (n >= 3) return { success: true };
    await kvSet(c, rk, n + 1, 3600000);
    const token = randomBytes(24).toString('hex');
    await kvSet(c, `reset:${token}`, { employeeId: doc.id, email }, RESET_TTL_MS);
    const settings = plain((await readDoc(c, 'settings/general')) || {});
    let emailSent = false;
    if (settings.emailWebhookUrl && /^https?:\/\//.test(baseUrl)) {
      try {
        const res = await fetch(settings.emailWebhookUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: email, subject: 'استعادة كلمة السر', body: `اضغط على الرابط ده لتحديد كلمة سر جديدة (صالح لمدة 30 دقيقة):\n${baseUrl}?resetToken=${token}`, attachments: [] }),
        });
        emailSent = res.ok;
      } catch (e) { console.error('reset email failed', e); }
    }
    return { success: true, emailSent };
  },

  async validateResetToken(c, data) {
    const r = data?.token ? await kvGet(c, `reset:${String(data.token)}`) : null;
    return { valid: !!r, reason: r ? null : 'expired' };
  },

  async confirmPasswordReset(c, data) {
    const pw = String(data?.newPassword || '');
    if (pw.length < 6) throw err('invalid-argument', 'كلمة السر لازم تكون 6 على الأقل');
    const key = `reset:${String(data?.token || '')}`;
    const r = await kvGet(c, key);
    if (!r) return { success: false, reason: 'invalid' };
    await kvDel(c, key);
    await updateEmp(c, r.employeeId, { pass: hashPassword(pw), sessionsRevokedAt: Date.now() });
    return { success: true };
  },
};

// ------------------------------------------------------------------ وظايف للموظف المسجّل
const adminOnly = (emp) => { if (emp.role !== 'admin') throw err('permission-denied', 'مسموح للأدمن بس'); };
const needPerm = (emp, ...keys) => { if (emp.role !== 'admin' && !keys.some((k) => emp.permissions?.[k])) throw err('permission-denied', 'مش عندك صلاحية التقرير ده'); };

const PRIVATE = {
  async me(c, _d, _env, emp) { return { user: publicUser(emp.id, await readDoc(c, `employees/${emp.id}`)) }; },

  async changeMyPassword(c, data, _env, emp) {
    const next = String(data?.next || '');
    if (next.length < 6) throw err('invalid-argument', 'الباسورد الجديد لازم يكون 6 حروف على الأقل');
    const raw = await readDoc(c, `employees/${emp.id}`);
    if (!verifyPassword(String(data?.current || ''), raw?.pass).valid) throw err('unauthenticated', 'الباسورد الحالي غلط');
    await updateEmp(c, emp.id, { pass: hashPassword(next) }, emp);
    return { ok: true };
  },

  // اقفل كل الجلسات المفتوحة على الأجهزة التانية (لو الباسورد اتسرب مثلاً)
  async revokeMySessions(c, _d, env, emp) {
    await updateEmp(c, emp.id, { sessionsRevokedAt: Date.now() }, emp);
    return { session: signSession({ sub: emp.id, role: emp.role }, env) };
  },

  async totpStatus(c, _d, _env, emp) { const raw = await readDoc(c, `employees/${emp.id}`); return { enabled: !!raw?.totpEnabled }; },
  async totpSetup(c, _d, _env, emp) {
    const secret = newTotpSecret();
    await updateEmp(c, emp.id, { totpPending: secret }, emp);
    return { secret, uri: totpUri(secret, emp.email || emp.name || emp.id) };
  },
  async totpEnable(c, data, _env, emp) {
    const raw = await readDoc(c, `employees/${emp.id}`);
    if (!raw?.totpPending || !verifyTotp(raw.totpPending, data?.code)) throw err('invalid-argument', 'الكود غلط. اتأكد إن ساعة الموبايل مظبوطة وجرّب الكود الجديد.');
    await updateEmp(c, emp.id, { totpSecret: raw.totpPending, totpPending: { __op: 'delete' }, totpEnabled: true }, emp);
    return { enabled: true };
  },
  async totpDisable(c, data, _env, emp) {
    const raw = await readDoc(c, `employees/${emp.id}`);
    if (!verifyPassword(String(data?.password || ''), raw?.pass).valid) throw err('unauthenticated', 'الباسورد غلط');
    if (raw?.totpEnabled && !verifyTotp(raw.totpSecret, data?.code)) throw err('invalid-argument', 'كود التحقق غلط');
    await updateEmp(c, emp.id, { totpSecret: { __op: 'delete' }, totpEnabled: false }, emp);
    return { enabled: false };
  },
  // الأدمن يلغي التحقق بخطوتين لموظف ضيّع موبايله
  async totpReset(c, data, _env, emp) {
    adminOnly(emp);
    const id = String(data?.employeeId || '');
    if (!(await loadEmployee(c, id))) throw err('not-found', 'الموظف مش موجود');
    await updateEmp(c, id, { totpSecret: { __op: 'delete' }, totpPending: { __op: 'delete' }, totpEnabled: false, sessionsRevokedAt: Date.now() }, emp);
    return { ok: true };
  },

  async submitInvoiceToETA(c, data, env) { return submitInvoiceToETA(c, data?.invoiceId, env); },

  async listSnapshots(c, _d, _e, emp) { adminOnly(emp); return { snapshots: await listSnapshots(c) }; },
  async snapshotCollections(c, data, _e, emp) { adminOnly(emp); return { collections: await snapshotCollections(c, String(data?.day)) }; },
  async snapshotFile(c, data, _e, emp) { adminOnly(emp); return { docs: await snapshotAsFile(c, String(data?.day), String(data?.coll)) }; },
  async backupNow(c, _d, _e, emp) { adminOnly(emp); return runBackup(c); },
  async restoreSnapshot(c, data, _e, emp) {
    adminOnly(emp);
    const mode = data?.mode === 'overwrite' ? 'overwrite' : 'missing';
    const restored = await restoreSnapshot(c, { day: String(data?.day), collections: (data?.collections || []).map(String), mode }, (writes) => commit(c, { writes }, { actor: emp }));
    (data?.collections || []).includes('employees') && restored.employees && forgetEmployee('*');
    return { restored };
  },

  // 📊 تقارير السيرفر
  // 🛡️ موظف الفرع كان بيشوف أرقام كل الفروع من تقارير السيرفر — دلوقتي فرعه بس (إلا لو معاه «كل المخازن»)
  async branchReport(c, data, _e, emp) { needPerm(emp, 'viewReports', 'viewFinance'); await healPayments(c); const wh = scopeWh(emp); const rows = await branchReport(c, data); return { rows: wh ? rows.filter((r) => r.warehouseId === wh) : rows }; },
  async maintenanceRevenue(c, data, _e, emp) { needPerm(emp, 'viewReports', 'viewFinance', 'viewDashboard'); await healPayments(c); const wh = scopeWh(emp); return maintenanceRevenue(c, { ...data, warehouseId: wh || String(data?.warehouseId || '') }); },
  async deadStock(c, data, _e, emp) { needPerm(emp, 'viewInventory', 'viewReports'); const wh = scopeWh(emp); return { rows: await deadStock(c, { ...data, warehouseId: wh || data?.warehouseId || '' }) }; },
  async commissions(c, data, _e, emp) { needPerm(emp, 'viewReports', 'viewFinance'); const wh = scopeWh(emp); return { rows: await commissions(c, { ...data, warehouseId: wh || '' }) }; },
  async warrantyLookup(c, data) { return { rows: await warrantyLookup(c, data) }; },
  async dailyStats(c, data, _e, emp) { needPerm(emp, 'viewReports', 'viewDashboard', 'viewFinance'); await healPayments(c); const wh = scopeWh(emp); return dailyStats(c, { ...data, warehouseId: wh || String(data?.warehouseId || '') }); },
  async itemMovement(c, data, _e, emp) {
    needPerm(emp, 'viewInventory', 'viewReports');
    const r = await itemMovementDocs(c, data || {});
    const conv = (rows) => rows.map((x) => ({ id: String(x.path).split('/').pop(), ...plain(JSON.parse(x.data)) }));
    return { transactions: conv(r.transactions), transfers: conv(r.transfers), returns: conv(r.returns), tickets: conv(r.tickets) };
  },
  async priceLog(c, data, _e, emp) { needPerm(emp, 'viewReports'); return { rows: await priceLog(c, data) }; },

  // 🔑 موافقة المدير على خصم أكبر من حد الموظف: المدير يكتب إيميله والباسورد (وكود التحقق لو مفعّل)
  async approveDiscount(c, data, env) {
    const email = normEmail(data?.email);
    const pct = Number(data?.pct) || 0;
    const tk = `throttle:${sha(`approve:${email}`)}`;
    const th = (await kvGet(c, tk)) || { attempts: 0, lockedUntil: 0 };
    if (th.lockedUntil > Date.now()) throw err('resource-exhausted', 'محاولات كتير غلط. استنى 5 دقايق.');
    const bad = async (m = 'بيانات المدير غلط') => { const n = th.attempts + 1; await kvSet(c, tk, { attempts: n, lockedUntil: n >= MAX_ATTEMPTS ? Date.now() + LOCK_MS : 0 }, 3600000); throw err('unauthenticated', m); };
    const mgr = email ? await findEmployeeByEmail(c, email) : null;
    if (!mgr || mgr.data.isDisabled || !verifyPassword(String(data?.password || ''), mgr.data.pass).valid) return bad();
    if (mgr.data.totpEnabled && !verifyTotp(mgr.data.totpSecret, data?.otp)) return bad('كود التحقق بتاع المدير غلط');
    const max = mgr.data.limits?.maxDiscountPercent;
    const allowed = mgr.data.role === 'admin' || mgr.data.permissions?.approveDiscounts || (max !== undefined && max !== null && max !== '' && Number(max) >= pct);
    if (!allowed) throw err('permission-denied', `${mgr.data.name || 'الموظف ده'} مش مسموح له يوافق على خصم ${pct}%`);
    await kvDel(c, tk);
    // توكن موقّع من السيرفر (24 ساعة عشان البيع من غير نت يتبعت بعدين): الفاتورة بتتحفظ بيه، والسيرفر بيتأكد منه — بدل اسم المدير اللي كان بيتكتب من المتصفح
    const token = signSession({ sub: mgr.id, kind: 'discount', pct }, env, 24);
    return { ok: true, name: mgr.data.name || email, id: mgr.id, token };
  },

  async auditLog(c, data, _e, emp) {
    adminOnly(emp);
    const lim = Math.min(Number(data?.limit) || 200, 1000);
    const args = []; let where = '1';
    if (data?.employeeId) { where = 'emp = ?'; args.push(String(data.employeeId)); }
    const { rows } = await c.execute(`SELECT seq, at, emp, name, summary FROM audit_log WHERE ${where} ORDER BY seq DESC LIMIT ${lim}`, args);
    return { entries: rows.map((r) => ({ ...r, summary: JSON.parse(r.summary || '{}') })) };
  },
};

export async function handleFnRequest(body, authHeader, env = process.env) {
  try {
    const c = await connection(env);
    await ensureSchema(c);
    const name = String(body?.name || '');
    if (PUBLIC[name]) return ok(JSON.stringify({ data: await PUBLIC[name](c, body?.data || {}, env) }));
    if (!PRIVATE[name]) throw err('not-found', `وظيفة مش معروفة: ${name}`);
    const emp = await sessionEmployee(c, authHeader, env);
    if (!emp) throw err('unauthenticated', 'لازم تسجيل دخول صالح');
    return ok(JSON.stringify({ data: await PRIVATE[name](c, body?.data || {}, env, emp) }));
  } catch (e) {
    return fail(e);
  }
}
