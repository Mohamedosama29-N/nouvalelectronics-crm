// @ts-check
// 🔐 جلسات الدخول بتاعة السيستم (بدل الدخول المجهول بتاع Firebase).
// بعد ما الموظف يدخل بالإيميل والباسورد، السيرفر بيدّيله «تذكرة» موقّعة فيها رقمه.
// كل طلب للداتا بيز لازم يكون معاه التذكرة دي، والسيرفر بيعرف منها مين الموظف وصلاحياته.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_HOURS = 24;

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

export function sessionSecret(env) {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
  // لو مفيش SESSION_SECRET: مفتاح ثابت مشتق من توكن Turso (سري أصلاً وعلى السيرفر بس)
  const base = env.TURSO_AUTH_TOKEN || env.TURSO_DATABASE_URL || '';
  if (!base) throw Object.assign(new Error('SESSION_SECRET مش مضبوط'), { code: 'failed-precondition' });
  return createHash('sha256').update(`erp-session-v1:${base}`).digest('hex');
}

export function signSession(payload, env, hours = SESSION_HOURS) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64u(JSON.stringify({ ...payload, iat: now, exp: now + hours * 3600, n: randomBytes(6).toString('hex') }));
  const sig = b64u(createHmac('sha256', sessionSecret(env)).update(body).digest());
  return `${body}.${sig}`;
}

export function verifySession(token, env) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expect = createHmac('sha256', sessionSecret(env)).update(body).digest();
  const got = unb64u(sig);
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  try {
    const p = JSON.parse(unb64u(body).toString('utf8'));
    if (!p.sub || !p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch { return null; }
}

// ------------------------------------------------------------ الباسورد
// 🛡️ قبل كده: SHA-256 + نص ثابت — لو قاعدة البيانات اتسربت، الباسوردات تتكسر بسرعة على أي كارت شاشة.
// دلوقتي: scrypt (بطيء عن قصد) بملح عشوائي لكل موظف، فوق نفس تجزئة SHA القديمة (s2$salt$hash).
// ده بيخلّي التحويل ممكن من غير الباسورد الأصلي: أي تجزئة قديمة بتتلف بـ scrypt على طول (wrapLegacyHash).
const PEPPER = 'nouval-erp-pw-v1::';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const preHash = (plain) => sha256(PEPPER + String(plain));
const s2 = (shaHex, salt = randomBytes(16).toString('hex')) => `s2$${salt}$${scryptSync(String(shaHex).toLowerCase(), salt, 32, SCRYPT).toString('hex')}`;
export const isLegacyHash = (v) => /^[a-f0-9]{64}$/i.test(String(v || ''));
export const isStrongHash = (v) => /^s2\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(String(v || ''));
export const hashPassword = (plain) => s2(preHash(plain));
/** تجزئة SHA قديمة (من المتصفح أو من قبل التحديث) → scrypt، من غير ما نحتاج الباسورد */
export const wrapLegacyHash = (shaHex) => s2(shaHex);
export const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};
export function verifyPassword(plain, stored) {
  const st = String(stored || '');
  if (isStrongHash(st)) {
    const [, salt, h] = st.split('$');
    return { valid: safeEqual(s2(preHash(plain), salt).split('$')[2], h), upgraded: false };
  }
  if (isLegacyHash(st)) { const valid = safeEqual(preHash(plain), st.toLowerCase()); return { valid, upgraded: valid }; }
  const valid = !!st && safeEqual(st, String(plain));
  return { valid, upgraded: valid };
}

// ------------------------------------------------------------ التحقق بخطوتين (TOTP — Google Authenticator)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
  const bytes = randomBytes(20); let bits = ''; let out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
function b32decode(s) {
  let bits = '';
  for (const ch of String(s).replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(ch); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
export function totpCode(secret, t = Date.now(), step = 30) {
  const counter = Math.floor(t / 1000 / step);
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
export function verifyTotp(secret, code, t = Date.now()) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6 || !secret) return false;
  return [-1, 0, 1].some((w) => safeEqual(totpCode(secret, t + w * 30000), c));
}
export const totpUri = (secret, account, issuer = 'Nouval ERP') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
