// 🧪 اختبارات المتصفح (Playwright): بتشغّل السيستم على داتا بيز تجريبية محلية وبتدخل بكل الأدوار.
// أول مرة: npx playwright install chromium — بعدها: npm run test:e2e
import { defineConfig } from '@playwright/test';

const PORT = 5199;
const DB = 'tests/e2e/.e2e.db';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1, // الاختبارات بتعدّل في نفس الداتا بيز بالترتيب
  retries: 0,
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.mjs',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'ar-EG',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      VITE_DB_BACKEND: 'turso',
      VITE_FIREBASE_API_KEY: 'e2e', VITE_FIREBASE_AUTH_DOMAIN: 'e2e.local', VITE_FIREBASE_PROJECT_ID: 'e2e',
      VITE_FIREBASE_STORAGE_BUCKET: 'e2e', VITE_FIREBASE_MESSAGING_SENDER_ID: '1', VITE_FIREBASE_APP_ID: '1:1:web:1',
      VITE_ENCRYPTION_KEY: 'e2e-encryption-key-123456789',
      VITE_TURSO_POLL_MS: '3000',
      TURSO_DATABASE_URL: `file:${DB}`,
      SESSION_SECRET: 'e2e-secret-e2e-secret-e2e-secret-123',
    },
  },
});
