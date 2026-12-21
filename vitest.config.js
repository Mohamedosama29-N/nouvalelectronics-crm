import { defineConfig } from 'vite';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // اختبارات المتصفح (Playwright) ليها أمر لوحدها: npm run test:e2e
    exclude: ['**/node_modules/**', 'tests/e2e/**'],
  },
});
