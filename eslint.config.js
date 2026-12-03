import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
  {
    // كود السيرفر (Vercel) وسكربتات النقل بتشتغل على Node
    files: ['api/**/*.js', 'server/**/*.js', 'scripts/**/*.{js,mjs}', 'vite.config.js', 'functions/**/*.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // ملفات بتشتغل جوه المتصفح كـ Service Worker / Web Worker
    files: ['public/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.worker, firebase: 'readonly' } },
    rules: { 'no-unused-vars': 'off' },
  },
])
