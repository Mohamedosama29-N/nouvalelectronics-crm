# 🗄️ نقل الداتا بيز من Firebase إلى Turso

## الفكرة باختصار

- **مفيش ولا شاشة في السيستم اتغيرت.** كل الكود لسه بيستورد من `firebase/firestore` زي ما هو، وأنا عملت بديل بنفس الواجهة شغال على Turso (`src/firebase/turso/firestore.js`).
- المتصفح **مابيكلمش Turso مباشرة**. كل طلب بيروح لـ `/api/db` (Vercel Function)، وهي اللي معاها توكن Turso. يعني التوكن عمره ما بيوصل للمتصفح.
- **الدخول (Firebase Authentication) زي ما هو.** السيرفر بيتأكد إن كل طلب معاه توكن دخول سليم من مشروع Firebase بتاعك، وده نفس مستوى الحماية اللي كان في `firestore.rules`.
- **التبديل بمتغير واحد:** `VITE_DB_BACKEND=turso`. ولو شلته وعملت Redeploy، السيستم بيرجع على Firebase فوراً.

## الخطوات (مرة واحدة)

### 1) اعمل داتا بيز على Turso
1. ادخل على https://app.turso.tech واعمل Database جديدة. اختار المنطقة **Ireland (aws-eu-west-1)**، لأنها نفس منطقة الـ API على Vercel (`dub1` في `vercel.json`).
2. خد الـ **URL**، وشكله كده: `libsql://اسم-الداتابيز-اسمك.turso.io`.
3. اعمل **Token** للداتا بيز (Create Token) بصلاحية Read & Write.

### 2) حط المتغيرات على Vercel
روح على **Vercel › المشروع › Settings › Environment Variables** وضيف المتغيرات دي:

| الاسم | القيمة |
|---|---|
| `TURSO_DATABASE_URL` | الـ URL من الخطوة 1 |
| `TURSO_AUTH_TOKEN` | التوكن من الخطوة 1 |
| `FIREBASE_PROJECT_ID` | نفس قيمة `VITE_FIREBASE_PROJECT_ID` |

⚠️ **ماتكتبش `VITE_` قبل `TURSO_...`.** أي متغير بيبدأ بـ `VITE_` بيتكشف في المتصفح.
وماتضيفش `VITE_DB_BACKEND` لسه.

ارفع الكود الجديد واعمل Deploy. السيستم هيفضل شغال على Firebase عادي.

### 3) انقل البيانات (وقت ما المحل قافل)
على جهازك، جوه فولدر المشروع:

1. نزّل مفتاح حساب الخدمة: **Firebase Console › ⚙️ Project settings › Service accounts › Generate new private key**، واحفظه في فولدر المشروع باسم `serviceAccount.json`.
2. ضيف في ملف `.env` على جهازك:
   ```
   TURSO_DATABASE_URL=libsql://...
   TURSO_AUTH_TOKEN=...
   ```
3. لو فولدر `functions/node_modules` مش موجود، شغّل مرة واحدة: `cd functions && npm install && cd ..`
4. شغّل النقل:
   ```
   npm run db:migrate -- --key serviceAccount.json
   ```

السكربت هيعمل الآتي:
- **بيقرا من Firestore بس**، وعمره ما بيعدّل أو يمسح فيه أي حاجة.
- بيعرض عدد المستندات، وبعدين ينقلها، وفي الآخر يقارن العدد collection بـ collection (✅ / ⚠️).
- لو وقف في النص (النت قطع، أو حصة القراءات المجانية اليومية 50,000 خلصت)، **شغّل نفس الأمر تاني وهيكمّل من مكانه.**
- لو ظهرت رسالة إن فيه subcollections، شغّله تاني وزوّد `--deep`.

لازم كل السطور تبقى ✅ قبل ما تكمّل.

### 4) حوّل السيستم على Turso
على Vercel، ضيف المتغير `VITE_DB_BACKEND` = `turso`، وبعدين اعمل **Redeploy**.

افتح السيستم وجرّب: بيع فاتورة، وإضافة صنف، وتعديل عميل، وافتح التقارير.

### 5) بعد ما تتأكد
- امسح ملف `serviceAccount.json` من جهازك، لأن ده مفتاح كامل لمشروع Firebase.
- لو حبيت تتأكد إن مفيش حاجة اتعدّلت في Firestore بعد النقل: `npm run db:verify -- --key serviceAccount.json`

## الرجوع لـ Firebase (لو احتجت)
امسح `VITE_DB_BACKEND` من Vercel واعمل Redeploy.
⚠️ **خد بالك:** أي حاجة اتسجلت على Turso بعد التحويل مش هتبقى موجودة في Firebase.

## حاجات لازم تعرفها
- **التحديث اللحظي:** الشاشات المفتوحة (المطبخ، لوحة التحكم، وغيرها) بتسأل السيرفر كل 15 ثانية «إيه اللي اتغير؟». الطلب ده صغير جداً، والاستعلام مابيتعادش غير لو الجدول بتاعه اتغير. تعديلاتك إنت بتظهر عندك فوراً. لو عايز تغيّر المدة، استخدم `VITE_TURSO_POLL_MS`. الأقل من كده بيزوّد عدد الطلبات على Vercel، والخطة المجانية فيها حوالي مليون طلب في الشهر.
- **النت يقطع:**
  - آخر بيانات اتقرت بتتعرض من على الجهاز.
  - البيع والتعديلات بتتحفظ على الجهاز وتتبعت لوحدها لما النت يرجع، ومن غير ما تتكرر.
  - الـ transactions، زي خصم المخزون في البيع، محتاجة نت. ده نفس اللي كان بيحصل في Firebase.
- **Cloud Functions (لو كانت شغالة عندك على خطة Blaze):** الفاتورة الإلكترونية ETA، وإشعارات التذكرة الجديدة ونقص المخزون، والتقرير اليومي، والنسخة الاحتياطية المجدولة، كلها بتقرا من Firestore مباشرة. بعد التحويل مش هتشوف البيانات الجديدة، ومحتاجة تتنقل لـ Vercel Functions. لو مش مفعّلة، وده الظاهر من `.env`، مفيش أي تأثير.
- **الحماية:** زي ما كانت بالظبط. أي حد معاه دخول Firebase، حتى الدخول المجهول، يقدر يقرا ويكتب. الملاحظة الأمنية اللي في `firestore.rules` لسه قائمة، وحلها هو الدخول الحقيقي (`VITE_AUTH_MODE=firebase`).
- **تجربة محلية:**
  - `npm run db:selftest` بيجرب كل العمليات على SQLite من غير نت، ومحتاج Node 22.
  - للتشغيل على جهازك بداتا بيز محلية، حط في `.env`: `VITE_DB_BACKEND=turso` و `TURSO_DATABASE_URL=file:local.db`، وبعدين شغّل `npm run dev`.

## الملفات
| الملف | دوره |
|---|---|
| `src/firebase/turso/firestore.js` | بديل `firebase/firestore` في المتصفح: الاستعلامات، والكتابة، والـ transactions، والتحديث اللحظي، والشغل من غير نت |
| `src/firebase/turso/wire.js` | صيغة تخزين التواريخ وباقي الأنواع، وتنفيذ `increment` و`arrayUnion` و`serverTimestamp` |
| `api/db.js` + `server/*` | الـ API على Vercel: التحقق من الدخول، وترجمة الاستعلامات لـ SQL، والكتابة الذرية |
| `scripts/migrate-firestore-to-turso.mjs` | نقل البيانات والتحقق منها |
| `scripts/selftest-turso.mjs` | اختبار شامل |
