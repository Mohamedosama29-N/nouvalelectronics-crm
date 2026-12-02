#!/usr/bin/env node
// 🚚 نقل كل بيانات Firestore إلى Turso — من غير ما يضيع أي مستند.
//
// التشغيل (من فولدر المشروع):
//   node scripts/migrate-firestore-to-turso.mjs --key serviceAccount.json
//
// خيارات:
//   --key <file>     ملف مفتاح حساب الخدمة من Firebase (Project settings › Service accounts › Generate new private key)
//   --only a,b       ينقل collections معينة بس
//   --deep           ينقل كمان الـ subcollections (لو موجودة) — بيكلّف قراءات زيادة
//   --verify         مايكتبش حاجة، بس يقارن العدد في Firestore بالعدد في Turso
//   --fresh          يبدأ من الأول ويتجاهل نقطة التوقف المحفوظة
//
// محتاج في .env (أو متغيرات بيئة): TURSO_DATABASE_URL و TURSO_AUTH_TOKEN
//
// ✅ الأمان:
//  - السكربت بيقرا من Firestore بس، عمره ما بيعدّل أو يمسح فيه حاجة.
//  - لو وقف في النص (النت قطع / حصة القراءات اليومية خلصت) شغّله تاني وهيكمل من مكان ما وقف.
//  - تشغيله أكتر من مرة آمن: مابيكتبش فوق مستند اتعدّل من السيستم بعد التحويل لـ Turso، ولا بيرجّع مستند اتمسح.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { encodeValue } from '../src/firebase/turso/wire.js';
import { countByParent, ensureSchema, importDocs } from '../server/dbCore.js';
import { createTursoClient } from '../server/turso.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECKPOINT = path.join(ROOT, '.migration-checkpoint.json');
const PAGE = 300;

// ------------------------------------------------------------ args + env
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadDotEnv(path.join(ROOT, '.env'));
loadDotEnv(path.join(ROOT, '.env.local'));

const die = (msg, code = 1) => { console.error(`\n❌ ${msg}\n`); process.exit(code); };
const keyFile = opt('key') || process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keyFile || !fs.existsSync(keyFile)) die('حدد ملف مفتاح حساب الخدمة: --key serviceAccount.json\n   (Firebase Console › Project settings › Service accounts › Generate new private key)');
if (!process.env.TURSO_DATABASE_URL) die('TURSO_DATABASE_URL مش موجود في .env');

// ------------------------------------------------------------ firebase-admin (موجود في functions/node_modules)
let admin;
try {
  const req = createRequire(path.join(ROOT, 'functions', 'package.json'));
  admin = { app: req('firebase-admin/app'), fs: req('firebase-admin/firestore') };
} catch {
  die('مكتبة firebase-admin مش متسطبة. شغّل مرة واحدة:  cd functions && npm install && cd ..');
}
const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
admin.app.initializeApp({ credential: admin.app.cert(key), projectId: key.project_id });
const fsdb = admin.fs.getFirestore();
const FieldPath = admin.fs.FieldPath;

// ------------------------------------------------------------ Turso
async function tursoConn() {
  const url = process.env.TURSO_DATABASE_URL;
  if (url.startsWith('file:')) { const { createLocalClient } = await import('../server/sqliteLocal.js'); return createLocalClient(url.slice(5)); }
  return createTursoClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
}
const conn = await tursoConn();
await ensureSchema(conn);

// ------------------------------------------------------------ checkpoint
let cp = { project: key.project_id, collections: {} };
if (!flag('fresh') && fs.existsSync(CHECKPOINT)) {
  const saved = JSON.parse(fs.readFileSync(CHECKPOINT, 'utf8'));
  if (saved.project === key.project_id) cp = saved;
}
const saveCp = () => fs.writeFileSync(CHECKPOINT, JSON.stringify(cp, null, 2));

const isQuota = (e) => e?.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(String(e?.message));
const fmt = (n) => Number(n).toLocaleString('en-US');

async function countFs(ref) { const s = await ref.count().get(); return s.data().count; }

const toTurso = (d) => ({
  path: d.ref.path,
  data: encodeValue(d.data()) || {},
  createdMs: d.createTime?.toMillis?.(),
  updatedMs: d.updateTime?.toMillis?.(),
});

// نسخ collection بالصفحات، وبيحفظ آخر مستند اتنقل عشان يكمل لو وقف
async function copyCollection(collRef, state, deep) {
  let last = state.last || null;
  const seen = last ? null : new Set(); // لو النقل بدأ من الأول في المرة دي، نعرف إيه اللي اتمسح من Firestore
  for (;;) {
    let q = collRef.orderBy(FieldPath.documentId()).limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    await importDocs(conn, snap.docs.map(toTurso));
    if (seen) snap.docs.forEach((d) => seen.add(d.ref.path));
    if (deep) for (const d of snap.docs) for (const sub of await d.ref.listCollections()) await copyCollection(sub, {}, true);
    last = snap.docs[snap.docs.length - 1].id;
    state.last = last; state.copied = (state.copied || 0) + snap.size;
    saveCp();
    process.stdout.write(`\r   ${collRef.path}: ${fmt(state.copied)} مستند`);
    if (snap.size < PAGE) break;
  }
  process.stdout.write('\n');
  if (seen) await pruneRemoved(collRef.path, seen);
}

// مستند اتمسح من Firestore بعد نقل سابق، والسيستم ما لمسهوش على Turso (ver = 0) → يتشال من Turso كمان
async function pruneRemoved(parent, seen) {
  const { rows } = await conn.execute('SELECT path FROM docs WHERE parent = ? AND ver = 0', [parent]);
  const gone = rows.map((r) => r.path).filter((p) => !seen.has(p));
  for (let i = 0; i < gone.length; i += 400) {
    const chunk = gone.slice(i, i + 400);
    await conn.execute(`DELETE FROM docs WHERE ver = 0 AND path IN (${chunk.map(() => '?').join(',')})`, chunk);
  }
  if (gone.length) console.log(`   🧹 ${parent}: ${gone.length} مستند اتمسح من Firestore بعد النقل اللي فات — اتشال من Turso`);
}

// ------------------------------------------------------------ main
const only = opt('only') ? new Set(opt('only').split(',').map((s) => s.trim())) : null;
const quotaExit = () => die('حصة القراءات اليومية في Firebase خلصانة دلوقتي (قبل ما النقل يبدأ). مفيش أي حاجة اتنقلت ولا اتغيرت.\n   الحصة بتتجدد الساعة 10 الصبح بتوقيت مصر، أو فعّل خطة Blaze مؤقتاً وشغّل الأمر تاني.', 2);
process.on('unhandledRejection', (e) => { if (isQuota(e)) quotaExit(); console.error(e); process.exit(1); });
let roots;
try { roots = (await fsdb.listCollections()).filter((c) => !only || only.has(c.id)); } catch (e) { if (isQuota(e)) quotaExit(); throw e; }
console.log(`\n📦 مشروع Firebase: ${key.project_id}  →  Turso: ${process.env.TURSO_DATABASE_URL}`);
console.log(`   ${roots.length} collection\n`);

const fsCounts = {};
let total = 0;
try { for (const c of roots) { fsCounts[c.id] = await countFs(c); total += fsCounts[c.id]; } } catch (e) { if (isQuota(e)) quotaExit(); throw e; }

if (!flag('verify')) {
  console.log(`🔢 إجمالي المستندات: ${fmt(total)}  (النقل بيقرا كل مستند مرة واحدة)`);
  if (total > 45000) console.log('⚠️  ده أكتر من حصة القراءات المجانية اليومية (50,000). لو وقف، شغّله تاني بكره وهيكمل من مكانه.');

  // فحص سريع: فيه subcollections؟
  if (!flag('deep')) {
    const found = new Set();
    for (const c of roots) {
      const s = await c.limit(5).get();
      for (const d of s.docs) for (const sub of await d.ref.listCollections()) found.add(`${c.id}/*/${sub.id}`);
    }
    if (found.size) console.log(`⚠️  فيه subcollections: ${[...found].join(', ')} — شغّل السكربت بـ --deep عشان تتنقل هي كمان.`);
  }

  try {
    for (const c of roots) {
      const st = (cp.collections[c.id] ||= {});
      if (st.done) { console.log(`   ✓ ${c.id} (اتنقلت قبل كده)`); continue; }
      await copyCollection(c, st, flag('deep'));
      st.done = true; saveCp();
    }
  } catch (e) {
    saveCp();
    if (isQuota(e)) die('حصة القراءات اليومية في Firebase خلصت. كل اللي اتنقل محفوظ — شغّل نفس الأمر تاني بكره وهيكمل من مكانه.', 2);
    console.error(e);
    die('النقل وقف بسبب خطأ (اللي فوق). كل اللي اتنقل محفوظ — صلّح السبب وشغّل نفس الأمر تاني.', 3);
  }
}

// ------------------------------------------------------------ verify
console.log('\n🔍 مقارنة العدد (Firestore ↔ Turso):');
const tc = await countByParent(conn);
let bad = 0;
for (const c of roots) {
  const a = fsCounts[c.id]; const b = tc[c.id] || 0;
  const okRow = a === b;
  if (!okRow) bad += 1;
  console.log(`   ${okRow ? '✅' : '⚠️ '} ${c.id.padEnd(28)} ${fmt(a).padStart(9)}  ${fmt(b).padStart(9)}`);
}
if (bad) {
  console.log(`\n⚠️  ${bad} collection عددها مختلف. لو السيستم كان شغال وقت النقل ده طبيعي (حد ضاف/مسح) — شغّل السكربت تاني بـ --fresh وقت ما المحل قافل.`);
  process.exit(4);
}
if (!flag('verify')) { fs.rmSync(CHECKPOINT, { force: true }); }
console.log('\n✅ كل البيانات اتنقلت والعدد مطابق.\n');
process.exit(0);
