// 🪶 على Turso الوظايف بتشتغل على السيرفر بتاعنا (/api/fn) — Cloud Functions مش مستخدمة (شوف authStub.js)
export const getFunctions = () => ({});
export const httpsCallable = (_f, name) => async () => { throw Object.assign(new Error(`${name}: Cloud Functions مش متاحة على Turso`), { code: 'functions/unavailable' }); };
export const connectFunctionsEmulator = () => {};
