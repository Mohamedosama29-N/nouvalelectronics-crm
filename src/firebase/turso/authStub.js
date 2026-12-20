// 🪶 على Turso الدخول كله من السيرفر بتاعنا (/api/fn customLogin) — مكتبة Firebase Auth مش مستخدمة.
// الملف ده بيتحط مكانها وقت الـ build (vite alias) عشان تتشال من الملف الأساسي وأول فتح يبقى أسرع.
// أي دالة تسجيل دخول Firebase بترمي خطأ واضح بدل ما تشتغل بصمت.
const unavailable = (name) => async () => { throw Object.assign(new Error(`${name} مش متاح على Turso — الدخول بيتم من السيرفر`), { code: 'auth/operation-not-allowed' }); };
const stubAuth = { currentUser: null, authStateReady: async () => {}, signOut: async () => {}, onAuthStateChanged: () => () => {} };
export const getAuth = () => stubAuth;
export const signOut = async () => {};
export const onAuthStateChanged = (_a, cb) => { try { cb?.(null); } catch { /* */ } return () => {}; };
export const signInAnonymously = unavailable('signInAnonymously');
export const signInWithCustomToken = unavailable('signInWithCustomToken');
export const signInWithEmailAndPassword = unavailable('signInWithEmailAndPassword');
export const createUserWithEmailAndPassword = unavailable('createUserWithEmailAndPassword');
export const sendPasswordResetEmail = unavailable('sendPasswordResetEmail');
export const updatePassword = unavailable('updatePassword');
export const reauthenticateWithCredential = unavailable('reauthenticateWithCredential');
export const EmailAuthProvider = { credential: () => ({}) };
export const initializeAuth = getAuth;
export const inMemoryPersistence = {};
export const browserLocalPersistence = {};
export const setPersistence = async () => {};
