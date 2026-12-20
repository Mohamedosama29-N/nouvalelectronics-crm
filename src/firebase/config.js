import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  collection, doc, enablePersistentCacheIndexAutoCreation, getFirestore, getPersistentCacheIndexManager, initializeFirestore, persistentLocalCache, persistentMultipleTabManager
} from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

// 🛠️ FIX (أمان): كانت القيم الافتراضية (fallback) لمفاتيح Firebase مكتوبة
// صراحةً في الكود، فلو حد نسي يضبط متغيرات البيئة وقت الـ build، الكود
// كان بيشتغل بهدوء بمفاتيح المشروع القديم بدل ما يبلّغ بالمشكلة. دلوقتي
// التطبيق بيرفض يشتغل من الأساس لو متغيرات البيئة الأساسية مش مضبوطة،
// عشان محدش ينشر نسخة بمفاتيح غلط بالغلط.
const REQUIRED_ENV_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];
const missingEnvVars = REQUIRED_ENV_VARS.filter((key) => !import.meta.env[key]);
if (missingEnvVars.length > 0) {
  throw new Error(
    `إعدادات Firebase ناقصة. المتغيرات دي لازم تتضبط في ملف .env قبل التشغيل: ${missingEnvVars.join(', ')}`
  );
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// 🛠️ FIX: كان فيه console.log بيطبع تفاصيل إعدادات Firebase في الـ
// production build، وده مش لازم يظهر في الكونسول لمستخدم عادي.
if (import.meta.env.DEV) {
  console.log('🔥 Firebase Config Loaded:', {
    projectId: firebaseConfig.projectId,
    hasApiKey: !!firebaseConfig.apiKey,
  });
}

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// مُصدَّر عشان الخدمات اللي بتتحمّل عند الطلب (زي الذكاء الاصطناعي firebase/ai)
export const firebaseApp = app;

export const auth = getAuth(app);

// 📱 (8) كاش محلي دائم: السيستم بيفتح ويقرا آخر بيانات حتى من غير نت، والتعديلات بتتحفظ على
// الجهاز وبتتبعت لوحدها لما النت يرجع. لو المتصفح مش بيدعمه (وضع التصفح الخفي) بنرجع للعادي.
// 📉 (توفير القراءات) الكاش كبير (200MB) عشان المرايا المحلية (src/data/mirror.js) متتمسحش،
// والفهارس المحلية بتتعمل لوحدها عشان القراءة من الكاش تبقى سريعة.
export let persistentCacheOn = false;
// 🗄️ على Turso: مفيش كاش Firestore (الكاش والتعديلات وقت قطع النت بيتعملوا في src/firebase/turso/firestore.js)
export const DB_BACKEND = import.meta.env.VITE_DB_BACKEND === 'turso' ? 'turso' : 'firebase';
const makeDb = () => {
  if (DB_BACKEND === 'turso') return getFirestore(app);
  try {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return getFirestore(app);
    const d = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: 200 * 1024 * 1024 }) });
    persistentCacheOn = true;
    try { const m = getPersistentCacheIndexManager(d); if (m) enablePersistentCacheIndexAutoCreation(m); } catch { /* اختياري */ }
    return d;
  } catch (e) {
    console.warn('offline cache disabled', e?.code || e);
    return getFirestore(app);
  }
};
export const db = makeDb();

// 🆕 لاستدعاء الـ Cloud Functions (زي submitInvoiceToETA) من الواجهة.
// نفس الـ region المحدد في functions/index.js (europe-west1) عشان
// httpsCallable يوصل للفنكشن الصح.
export const functions = getFunctions(app, 'europe-west1');

// 📦 الإشعارات (FCM) بتتحمّل عند أول استخدام بس (بعد الدخول) — كانت جزء من الملف الأساسي وبتبطّأ أول فتح
let messagingPromise = null;
export const getMessagingLazy = () => {
  if (!messagingPromise) {
    messagingPromise = import('firebase/messaging')
      .then(async (m) => ((await m.isSupported?.().catch(() => false)) === false ? null : m.getMessaging(app)))
      .catch((error) => { console.warn('Firebase Messaging not available:', error); return null; });
  }
  return messagingPromise;
};

export const getCollRef = (collName) => collection(db, collName);

export const getDocRef = (collName, docId) => doc(db, collName, docId);

// مراجع مجموعات المنتجات والموديلات وأكواد الأعطال

export const getProductsColl = () => collection(db, 'products');

export const getModelsColl = () => collection(db, 'models');
