// 🔐 التحقق من توكن Firebase Authentication على السيرفر (من غير firebase-admin).
// نفس مستوى الحماية اللي كان في firestore.rules (request.auth != null):
// أي طلب للداتا بيز لازم يكون معاه ID token سليم من مشروع Firebase بتاعك.
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwks = null; let jwksUntil = 0; const keys = new Map();

const b64url = (s) => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const json = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function loadKeys(force = false) {
  if (!force && jwks && Date.now() < jwksUntil) return;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new Error(`jwks ${r.status}`);
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 3600);
  jwks = (await r.json()).keys || []; jwksUntil = Date.now() + maxAge * 1000; keys.clear();
}
async function keyFor(kid) {
  await loadKeys();
  if (!jwks.some((k) => k.kid === kid)) await loadKeys(true);
  const jwk = jwks.find((k) => k.kid === kid);
  if (!jwk) return null;
  if (!keys.has(kid)) keys.set(kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  return keys.get(kid);
}

export async function verifyFirebaseToken(token, projectId) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = json(parts[0]); const payload = json(parts[1]);
    if (header.alg !== 'RS256' || !header.kid) return null;
    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || payload.exp < now - 60 || payload.iat > now + 300) return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    return ok ? payload : null;
  } catch {
    return null;
  }
}
