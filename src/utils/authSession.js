import { httpsCallable } from 'firebase/functions';
import { signInWithCustomToken, signInAnonymously, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, functions } from '../firebase/config';
import { AUTH_MODE } from './secureAuth';
import { DB_IS_TURSO, callServerFn, clearSession, setSession } from './serverSession';

// الوضع الصارم: لما يتفعّل (VITE_REQUIRE_REAL_AUTH=true) مفيش دخول مجهول خالص،
// ولازم أي جلسة تكون من تسجيل دخول حقيقي عن طريق customLogin. يتفعّل بعد ما
// تتأكد إن الدخول الجديد شغال (وقبل نشر firestore.rules.strict).
// وضع الدخول الآمن (VITE_AUTH_MODE=firebase) برضه بيمنع الدخول المجهول
export const REQUIRE_REAL_AUTH = import.meta.env.VITE_REQUIRE_REAL_AUTH === 'true' || AUTH_MODE === 'firebase';

// على Turso الوظايف بتشتغل على Vercel (/api/fn) بدل Cloud Functions
export const callFunction = async (name, data) => (DB_IS_TURSO ? callServerFn(name, data) : (await httpsCallable(functions, name)(data)).data);

export const isRealSession = () => !!auth.currentUser && !auth.currentUser.isAnonymous;

// بيستنى Firebase يرجّع الجلسة المحفوظة قبل أي حاجة. 🛠️ مهم: signInAnonymously
// لو اتنادت وفي مستخدم حقيقي مسجّل بتبدّله بمستخدم مجهول، فلازم نتأكد الأول.
export async function initFirebaseAuth() {
  // 🛠️ على Turso الدخول كله من السيرفر بتاعنا — مفيش داعي لتسجيل دخول مجهول في Firebase
  // (كان بيعمل طلب شبكة لجوجل مع كل فتح للتطبيق، ولو جوجل مش متاح بيطلع خطأ في الكونسول)
  if (DB_IS_TURSO) return;
  await auth.authStateReady();
  if (!auth.currentUser && !REQUIRE_REAL_AUTH) {
    await signInAnonymously(auth);
  }
}

// تسجيل دخول حقيقي: السيرفر بيتحقق من الباسورد ويرجّع Custom Token، والواجهة
// بتقرا مستند الموظف الخاص بيها (uid = معرّف المستند) بنفس الشكل القديم.
export async function loginWithServer(email, password) {
  if (DB_IS_TURSO) {
    let r = await callServerFn('customLogin', { email, password });
    if (r?.needOtp) {
      // 🔐 التحقق بخطوتين: كود من تطبيق Google Authenticator
      const Swal = (await import('sweetalert2')).default;
      const ask = await Swal.fire(/** @type {any} */ ({
        title: 'كود التحقق', text: 'افتح تطبيق Google Authenticator واكتب الكود (6 أرقام)', input: 'text',
        inputAttributes: { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, dir: 'ltr' },
        showCancelButton: true, confirmButtonText: 'دخول', cancelButtonText: 'إلغاء', allowOutsideClick: false,
      }));
      if (!ask.isConfirmed) throw Object.assign(new Error('اتلغى'), { code: 'functions/cancelled' });
      r = await callServerFn('customLogin', { email, password, otp: String(ask.value || '').trim() });
    }
    setSession(r.session);
    return r.user;
  }
  const { token } = /** @type {any} */ (await callFunction('customLogin', { email, password }));
  const cred = await signInWithCustomToken(auth, token);
  const snap = await getDoc(doc(db, 'employees', cred.user.uid));
  if (!snap.exists()) {
    await signOut(auth);
    throw Object.assign(new Error('بيانات الموظف غير موجودة'), { code: 'employee-missing' });
  }
  const data = snap.data();
  return { id: snap.id, ...data, permissions: data.permissions || {} };
}

// أخطاء "الدالة مش منشورة/مش شغالة": في الوضع غير الصارم بس بنسمح بالرجوع
// للدخول القديم عشان محدش يتقفل برّه النظام أثناء الانتقال.
export const shouldUseLegacyFallback = (err) =>
  !REQUIRE_REAL_AUTH && !DB_IS_TURSO && ['functions/not-found', 'functions/unavailable', 'functions/internal', 'functions/unknown'].includes(err?.code);

export async function endSession() {
  clearSession();
  try { await signOut(auth); } catch { /* مفيش جلسة */ }
  if (!REQUIRE_REAL_AUTH) {
    try { await signInAnonymously(auth); } catch { /* هنحاول عند الدخول التالي */ }
  }
}
