#!/usr/bin/env node
// 🧹 مسح الملفات القديمة اللي مش مستخدمة في السيستم خالص (مفيش أي شاشة بتفتحها).
// اتحسبت أوتوماتيك من الملفات اللي التطبيق بيحمّلها فعلاً (على Firebase وعلى Turso).
// التشغيل:  node scripts/cleanup-unused.mjs        ← يعرض القايمة بس
//           node scripts/cleanup-unused.mjs --yes  ← يمسحهم (وبعدها git add -A و commit)
import fs from 'node:fs';

const FILES = [
  'src/1111',
  'src/MainLayout.js',
  'src/assets/hero.png',
  'src/assets/react.svg',
  'src/assets/vite.svg',
  'src/components/Layout/Layout.jsx',
  'src/components/Layout/Navbar.jsx',
  'src/components/Layout/ProtectedRoute.jsx',
  'src/components/Layout/Sidebar.jsx',
  'src/components/common/NotificationBell.jsx',
  'src/components/common/PageErrorBoundary.jsx',
  'src/components/dashboard/StatsCard.jsx',
  'src/components/pos/BarcodeScanner.jsx',
  'src/components/pos/CustomerCard.jsx',
  'src/contexts/AppContext.js',
  'src/contexts/AuthContext.jsx',
  'src/contexts/LanguageContext.jsx',
  'src/contexts/SystemContext.jsx',
  'src/contexts/ThemeContext.jsx',
  'src/hooks/useDarkMode.js',
  'src/hooks/useKeyboardShortcuts.js',
  'src/hooks/useLateKitchenOrders.js',
  'src/hooks/useOnlineStatus.js',
  'src/modules/audit/ActivityLogs.jsx',
  'src/modules/auth/RolesManager.jsx',
  'src/modules/bookings/BookingsManager.jsx',
  'src/modules/branches/BranchesManager.jsx',
  'src/modules/crm/CRMManager.jsx',
  'src/modules/data/ExportImport.jsx',
  'src/modules/data/ExportImportProducts.jsx',
  'src/modules/employees/EmployeesManager.jsx',
  'src/modules/inventory/RawMaterials.jsx',
  'src/modules/inventory/Recipes.jsx',
  'src/modules/kitchen/KitchenDisplay.jsx',
  'src/modules/loyalty/LoyaltyProgram.jsx',
  'src/modules/purchases/Purchases.jsx',
  'src/modules/purchases/Suppliers.jsx',
  'src/modules/reports/AdvancedReports.jsx',
  'src/pages/Auth/Login.jsx',
  'src/pages/Auth/Register.jsx',
  'src/pages/CashRegister/CashRegister.jsx',
  'src/pages/Customers/Customers.jsx',
  'src/pages/Dashboard/Dashboard.jsx',
  'src/pages/Expenses/Expenses.jsx',
  'src/pages/Invoices/InvoicesArchive.jsx',
  'src/pages/POS/POS.jsx',
  'src/pages/Products/Products.jsx',
  'src/pages/Reports/Reports.jsx',
  'src/pages/Settings/Backup.jsx',
  'src/pages/Settings/InvoiceSettings.jsx',
  'src/pages/Settings/Settings.jsx',
  'src/pages/Settings/SystemSettings.jsx',
  'src/pages/Settings/UsersManagement.jsx',
  'src/services/analyticsService.js',
  'src/services/auditLog.js',
  'src/services/bomService.js',
  'src/services/databaseSchema.js',
  'src/services/diagnostics.js',
  'src/services/firebase.js',
  'src/services/inventoryService.js',
  'src/services/invoiceNumberService.js',
  'src/services/liveCollections.js',
  'src/services/loyaltyService.js',
  'src/services/productService.js',
  'src/services/shiftService.js',
  'src/services/websocketService.js',
  'src/utils/logger.js',
  'src/utils/normalizeFirestore.js',
  'src/utils/seedDatabase.js',
  'src/utils/thermalPrint.js',
  'src/version.js',
];

const existing = FILES.filter((f) => fs.existsSync(f));
if (!process.argv.includes('--yes')) {
  console.log(existing.join('\n'));
  console.log(`\n${existing.length} ملف. شغّل نفس الأمر وزوّد --yes عشان يتمسحوا.`);
  process.exit(0);
}
for (const f of existing) fs.rmSync(f);
// فولدرات فضيت
for (const d of ['src/pages', 'src/modules', 'src/contexts', 'src/services', 'src/components/Layout']) {
  const walk = (p) => { if (!fs.existsSync(p)) return; for (const e of fs.readdirSync(p, { withFileTypes: true })) if (e.isDirectory()) walk(`${p}/${e.name}`); if (!fs.readdirSync(p).length) fs.rmdirSync(p); };
  walk(d);
}
console.log(`اتمسح ${existing.length} ملف. دلوقتي: git add -A && git commit -m "cleanup unused files"`);
