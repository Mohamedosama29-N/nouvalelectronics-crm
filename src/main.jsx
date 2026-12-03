import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// 📱 (8) تشغيل السيستم كتطبيق على الموبايل وفتحه من غير نت — في النسخة المنشورة بس
// 🔄 ملف ناقص بعد نشر جديد (الصفحة مفتوحة من قبل النشر) → ريفريش مرة واحدة بدل صفحة بيضا
window.addEventListener('vite:preloadError', (e) => {
  let last = 0; try { last = Number(sessionStorage.getItem('erp_chunk_reload') || 0); } catch { /* */ }
  if (Date.now() - last > 30000) { e.preventDefault(); try { sessionStorage.setItem('erp_chunk_reload', String(Date.now())); } catch { /* */ } window.location.reload(); }
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw', e)); });
}
