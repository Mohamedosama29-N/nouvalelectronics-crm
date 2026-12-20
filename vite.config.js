import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// 🗄️ VITE_DB_BACKEND=turso → كل الداتا بتروح لـ Turso بدل Firestore (شوف TURSO_MIGRATION.md).
// أي قيمة تانية (أو فاضية) → Firestore زي الأول. ده يخلّي الرجوع للقديم مجرد تغيير متغير وإعادة نشر.
const tursoDevApi = (env) => ({
  // وقت npm run dev: نفس /api/db اللي على Vercel بيشتغل جوه vite
  name: 'turso-dev-api',
  configureServer(server) {
    server.middlewares.use('/api/db', async (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* */ }
      const { handleDbRequest } = await import(new URL('./server/handler.js', import.meta.url).href);
      const out = await handleDbRequest(body, req.headers.authorization, { ...process.env, ...env });
      res.statusCode = out.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(out.body);
    });
    // 🛠️ /api/fn (تسجيل الدخول والتقارير) مكانش شغال في npm run dev، فمكانش ينفع تدخل السيستم محليًا على Turso
    server.middlewares.use('/api/fn', async (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* */ }
      const { handleFnRequest } = await import(new URL('./server/functions.js', import.meta.url).href);
      const out = await handleFnRequest(body, req.headers.authorization, { ...process.env, ...env });
      res.statusCode = out.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(out.body);
    });
  },
})

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const turso = env.VITE_DB_BACKEND === 'turso'
  const alias = [
    // 📊 عدّاد القراءات: أي import لـ 'firebase/firestore' بيعدّي على الغلاف (شوف src/firebase/firestoreMetered.js)
    { find: /^firebase\/firestore$/, replacement: fileURLToPath(new URL('./src/firebase/firestoreMetered.js', import.meta.url)) },
  ]
  if (turso) alias.push({ find: /^@firebase\/firestore$/, replacement: fileURLToPath(new URL('./src/firebase/turso/firestore.js', import.meta.url)) })
  // 🪶 على Turso: Firebase Auth و Cloud Functions مش مستخدمين (الدخول والوظايف من /api) — بدايل خفيفة
  // بتشيلهم من الملف الأساسي (أول فتح أسرع خصوصاً على الموبايل)
  if (turso) alias.push(
    { find: /^firebase\/auth$/, replacement: fileURLToPath(new URL('./src/firebase/turso/authStub.js', import.meta.url)) },
    { find: /^firebase\/functions$/, replacement: fileURLToPath(new URL('./src/firebase/turso/functionsStub.js', import.meta.url)) },
  )

  return {
    plugins: [react(), ...(turso ? [tursoDevApi(env)] : [])],
    resolve: { alias },
    build: {
      minify: 'esbuild',
      rollupOptions: {
        output: {
          // فصل مكتبات ثابتة في ملفات منفصلة: الكاش بتاع المتصفح بيفضل شغال بعد كل نشر
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            // مكتبة الذكاء الاصطناعي بتتحمّل عند أول استخدام بس (ملف لوحدها)
            if (id.includes('@firebase/ai') || id.includes('/firebase/ai')) return 'vendor-firebase-ai';
            if (id.includes('/firebase/') || id.includes('@firebase')) return 'vendor-firebase';
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'vendor-react';
          }
        }
      }
    }
  }
})
