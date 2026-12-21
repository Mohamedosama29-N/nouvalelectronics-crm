import React, { useState, useEffect, useCallback } from 'react';
import { InstallAppButton } from './components/common/InstallAppButton';
import { NO_BRANCH, NO_BRANCH_LABEL, setPartsSourceWarehouse } from './utils/branch';
import { parseHash, setHash } from './utils/router';

import {
  collection, getDoc, doc, onSnapshot
} from 'firebase/firestore';
import {
  LayoutDashboard,
  Package,
  Users,
  Receipt,
  Wallet,
  ArrowRightLeft,
  LogOut,
  KeyRound,
  AlertTriangle,
  Settings,
  Store,
  History,
  AlertOctagon,
  Loader2,
  Menu,
  UserCog,
  CheckCircle2,
  Shield,
  ChevronDown,
  FileText,
  MessageSquare,
  ShieldCheck,
  Sun,
  Moon,
  Webhook,
  Search as SearchIcon,
  PhoneCall,
  Network,
  Building2,
  Wrench,
  HardHat,
  Truck,
  Brain,
  RotateCcw
} from 'lucide-react';
import { LoginScreen } from './components/auth/LoginScreen';
import { REQUIRE_REAL_AUTH, initFirebaseAuth, isRealSession, endSession } from './utils/authSession';
import { DB_IS_TURSO, getSession } from './utils/serverSession';
import { initAppCheck } from './utils/secureAuth';
import { BackupReminder, QuotaBanner, UsageWarning } from './components/ai/BackupReminder';
import { FREE_LIMITS, flushUsage, readUsageToday } from './utils/readMeter';
import { setSharedUsage } from './utils/quotaGuard';
import { OfflineBadge } from './components/common/OfflineBadge';
import { ChangeMyPassword } from './components/auth/ChangeMyPassword';
import { runBackgroundJobs } from './utils/backgroundJobs';
import { hasPerm, setExportGuard } from './utils/permissions';
import { ThemeProvider } from './components/common/ThemeProvider';
import { USER_ROLES } from './constants/roles';
import { auth, db } from './firebase/config';
import { friendlyMessage, showError, showInfo, showSuccess, showWarning } from './utils/alerts';
import { onMessageListener, requestNotificationPermission } from './utils/messaging';
import {} from './utils/offlineDb';
import { syncManager } from './utils/syncManager';
import { clearUserFromStorage, loadUserFromStorage, saveUserToStorage } from './utils/userStorage';
import { onNavigate, requestNavigation } from './utils/appEvents';

// 🛠️ FIX (أداء): الصفحات دي كانت كلها بتتحمّل مع أول تحميل للتطبيق حتى
// لو المستخدم فاتح شاشة واحدة بس (مثلاً الداشبورد). دلوقتي كل صفحة بتتحمّل
// (code-split) لما المستخدم يفتحها فعليًا لأول مرة، فحجم أول تحميل للتطبيق
// بيقل بشكل كبير، وده بيقلل الوقت اللي بياخده فتح النظام خصوصًا على نت بطيء
// أو لما عدد كبير من المستخدمين يفتحوا النظام في نفس الوقت.
// 🔄 بعد كل نشر جديد أسماء ملفات الشاشات بتتغير، فلو الصفحة كانت مفتوحة من قبل النشر
// فتح شاشة جديدة كان بيطلّع صفحة بيضا (404) لحد ما تعمل ريفريش. دلوقتي بتعمل ريفريش لوحدها مرة واحدة.
const reloadOnStaleChunk = (err) => {
  const stale = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(String(err?.message || err));
  if (stale) {
    let last = 0; try { last = Number(sessionStorage.getItem('erp_chunk_reload') || 0); } catch { /* */ }
    if (Date.now() - last > 30000) { try { sessionStorage.setItem('erp_chunk_reload', String(Date.now())); } catch { /* */ } window.location.reload(); return new Promise(() => {}); }
  }
  throw err;
};
const lazyPage = (loader, exportName) =>
  React.lazy(() => loader().then((m) => ({ default: m[exportName] })).catch(reloadOnStaleChunk));

const DashboardView = lazyPage(() => import('./components/dashboard/DashboardView'), 'DashboardView');
const InventoryManager = lazyPage(() => import('./components/inventory/InventoryManager'), 'InventoryManager');
const LowStockView = lazyPage(() => import('./components/inventory/LowStockView'), 'LowStockView');
const EnhancedTransferManager = lazyPage(() => import('./components/transfers/EnhancedTransferManager'), 'EnhancedTransferManager');
const POSManager = lazyPage(() => import('./components/pos/POSManager'), 'POSManager');
const EnhancedCustomerManager = lazyPage(() => import('./components/customers/EnhancedCustomerManager'), 'EnhancedCustomerManager');
const ReturnsManager = lazyPage(() => import('./components/returns/ReturnsManager'), 'ReturnsManager');
const ReturnsWarehouseManager = lazyPage(() => import('./components/returns/ReturnsWarehouseManager'), 'ReturnsWarehouseManager');
const EnhancedTicketManager = lazyPage(() => import('./components/tickets/EnhancedTicketManager'), 'EnhancedTicketManager');
const InvoicesManager = lazyPage(() => import('./components/invoicesArchive/InvoicesManager'), 'InvoicesManager');
const ReportsManager = lazyPage(() => import('./components/reports/ReportsManager'), 'ReportsManager');
const FinanceManager = lazyPage(() => import('./components/finance/FinanceManager'), 'FinanceManager');
const WarrantyAlertsView = lazyPage(() => import('./components/warranty/WarrantyAlertsView'), 'WarrantyAlertsView');
const SettingsManager = lazyPage(() => import('./components/settings/SettingsManager'), 'SettingsManager');
const StockForecastPanel = lazyPage(() => import('./components/ai/StockForecastPanel'), 'StockForecastPanel');
const AskAssistant = lazyPage(() => import('./components/ai/AskAssistant'), 'AskAssistant');
const CommandPalette = lazyPage(() => import('./components/ai/CommandPalette'), 'CommandPalette');
const CallCenterView = lazyPage(() => import('./components/ai/CallCenterView'), 'CallCenterView');
const NetworkHub = lazyPage(() => import('./components/ai/NetworkHub'), 'NetworkHub');
const CenterPortal = lazyPage(() => import('./components/ai/CenterPortal'), 'CenterPortal');
const MyTickets = lazyPage(() => import('./components/ai/MyTickets'), 'MyTickets');
const TechHub = lazyPage(() => import('./components/ai/TechHub'), 'TechHub');
const AccountsHub = lazyPage(() => import('./components/ai/AccountsHub'), 'AccountsHub');
const KnowledgeHub = lazyPage(() => import('./components/ai/KnowledgeHub'), 'KnowledgeHub');
const SecurityCenter = lazyPage(() => import('./components/ai/SecurityCenter'), 'SecurityCenter');
const ExtrasHub = lazyPage(() => import('./components/ai/ExtrasHub'), 'ExtrasHub');
const AttendanceWidget = lazyPage(() => import('./components/ai/AttendanceWidget'), 'AttendanceWidget');
const NotificationBell = lazyPage(() => import('./components/ai/NotificationBell'), 'NotificationBell');
const EnhancedWarehouseManager = lazyPage(() => import('./components/warehouses/EnhancedWarehouseManager'), 'EnhancedWarehouseManager');
const EnhancedUserManagement = lazyPage(() => import('./components/users/EnhancedUserManagement'), 'EnhancedUserManagement');
const EmployeeProfileView = lazyPage(() => import('./components/users/EmployeeProfileView'), 'EmployeeProfileView');
const PublicRatingPage = React.lazy(() => import('./components/tickets/PublicRatingPage').catch(reloadOnStaleChunk));
const PublicBookingPage = React.lazy(() => import('./components/tickets/PublicBookingPage').catch(reloadOnStaleChunk));
const PublicTrackPage = React.lazy(() => import('./components/tickets/PublicTrackPage').catch(reloadOnStaleChunk));
const ResetPasswordScreen = lazyPage(() => import('./components/auth/ResetPasswordScreen'), 'ResetPasswordScreen');

function PageLoadingFallback() {
  return (
    <div className="flex items-center justify-center h-96">
      <Loader2 className="w-8 h-8 animate-spin text-teal-600" />
    </div>
  );
}

export default function App() {
  // استعادة المستخدم من localStorage عند تحميل التطبيق (في الوضع الصارم بعد التأكد من جلسة Firebase)
  // على Turso: المستخدم المحفوظ بيرجع بس لو تذكرة الدخول بتاعة السيرفر لسه صالحة
  const [appUser, setAppUser] = useState(() => (REQUIRE_REAL_AUTH || (DB_IS_TURSO && !getSession()) ? null : loadUserFromStorage()));
  const rawAppUser = appUser;
  const [fbReady, setFbReady] = useState(false);
  const [firebaseError, setFirebaseError] = useState(null);
  const [isConnecting, setIsConnecting] = useState(!REQUIRE_REAL_AUTH);
  const [showChangePass, setShowChangePass] = useState(false);
  
const [currentView, setCurrentView] = useState(() => {
  // 🔗 اللينك (#/tickets) أولاً، بعده اختصارات التطبيق (?view=my_tickets)، وبعدها آخر صفحة كانت مفتوحة
  const fromHash = parseHash().view; if (fromHash) return fromHash;
  try { const v = new URLSearchParams(window.location.search).get('view'); if (v && /^[a-z_]+$/.test(v)) return v; } catch { /* */ }
  // محاولة استعادة الصفحة من localStorage
  const savedView = localStorage.getItem('nouval_current_view');
  return savedView || 'dashboard';
});

// حفظ الصفحة الحالية في localStorage عند تغييرها
useEffect(() => {
  localStorage.setItem('nouval_current_view', currentView);
  // 🔗 اللينك بيتبع الصفحة (كل تنقّل = خطوة في «رجوع»)؛ أول مرة بنستبدل من غير ما نزوّد خطوة
  const h = parseHash();
  if (h.view !== currentView) setHash(currentView, null, { replace: !h.view });
}, [currentView]);

// ⬅️ زرار «رجوع/للأمام» في المتصفح والموبايل
useEffect(() => {
  const onPop = () => {
    const { view, id } = parseHash();
    if (!view) return;
    setCurrentView(view);
    if (view === 'tickets' && id) requestNavigation('tickets', { kind: 'ticket', id });
  };
  window.addEventListener('popstate', onPop);
  // لينك تذكرة مباشر (#/tickets/<id>) أول ما السيستم يفتح
  const first = parseHash();
  if (first.view === 'tickets' && first.id) setTimeout(() => requestNavigation('tickets', { kind: 'ticket', id: first.id }), 0);
  return () => window.removeEventListener('popstate', onPop);
}, []);


  // 🧭 مجموعات القائمة الجانبية المطوية (بتتفتكر على الجهاز)
  const [collapsedNav, setCollapsedNav] = useState(() => { try { return JSON.parse(localStorage.getItem('nouval_nav_collapsed') || '{}'); } catch { return {}; } });
  const toggleNavGroup = (id) => setCollapsedNav((c) => { const n = { ...c, [id]: !c[id] }; try { localStorage.setItem('nouval_nav_collapsed', JSON.stringify(n)); } catch { /* */ } return n; });
  const [viewedUser, setViewedUser] = useState(null);
  // ✨ ميزة جديدة: ربط التذكرة بالفاتورة - بيانات مؤقتة بتتنقل من شاشة
  // التذاكر لشاشة نقطة البيع لما يتم إنشاء فاتورة من تذكرة صيانة
  const [pendingTicketInvoice, setPendingTicketInvoice] = useState(null);
  const [lowStockItems, setLowStockItems] = useState([]);

  const [notifications, setNotifications] = useState([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });
  
  const [warehouses, setWarehouses] = useState([{id: 'main', name: 'المخزن الرئيسي'}]);
  const [warehouseMap, setWarehouseMap] = useState(/** @type {Record<string, any>} */ ({'main': 'المخزن الرئيسي', [NO_BRANCH]: NO_BRANCH_LABEL}));
  const [systemSettings, setSystemSettings] = useState(/** @type {Record<string, any>} */ ({ 
    systemName: 'نوڤال ERP', 
    storeName: 'نوڤال للإلكترونيات', 
    invoiceLogo: '',
    invoiceDisplayMode: 'detailed',
    invoiceTemplate: {
      showLogo: true,
      showStoreName: true,
      showCustomerInfo: true,
      showItems: true,
      showPrices: true,
      showDiscount: true,
      showTax: true,
      showFees: true,
      showFooter: true,
      showPaymentMethod: true,
      showNotes: true,
      showTechnician: true,
      fontSize: 'normal',
      paperSize: '80mm'
    },
    taxRate: 14,
    footerText: 'شكراً لتعاملكم معنا.', 
    installationFees: [],
    productCategories: [],
    technicians: [],
    maintenanceCenters: [],
    // ✨ ميزة جديدة: تنبيهات النواقص التلقائية (بريد/واتساب عبر Webhook)
    lowStockAlerts: {
      enabled: false,
      webhookUrl: '',
      frequencyHours: 24
    },
    // ✨ ميزة جديدة: إشعار العميل تلقائيًا عند تغيير حالة تذكرته
    ticketNotifications: {
      enabled: false,
      webhookUrl: ''
    },
    // ✨ ميزة جديدة: تنبيه اقتراب انتهاء ضمان المنتجات المباعة
    warrantyAlerts: {
      enabled: false,
      webhookUrl: '',
      daysBeforeExpiry: 30
    },
    // ✨ ميزة جديدة: تسجيل خروج تلقائي بعد فترة خمول (بالدقائق)
    autoLogoutMinutes: 30,
    // ✨ ميزة جديدة: تتبع SLA للتذاكر (المدة المستهدفة للحل حسب الأولوية بالساعات)
    ticketSLA: {
      high: 4,
      medium: 24,
      low: 72
    },
    // ✨ ميزة جديدة: رابط خدمة إرسال البريد الإلكتروني (كان الرابط قبل كده وهمي وثابت)
    emailWebhookUrl: ''
  }));

  // تفعيل/إلغاء الوضع الداكن
  useEffect(() => {
    localStorage.setItem('darkMode', JSON.stringify(darkMode));
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const notify = useCallback((msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setNotifications(prev => [...prev, { id, msg, type }]);
    setTimeout(() => setNotifications(prev => prev.filter(n => n.id !== id)), 4000);
  }, []);

  const testFirebaseConnection = useCallback(async () => {
    try {
      setIsConnecting(true);
      setFirebaseError(null);
      
      if (DB_IS_TURSO) {
        const r = await fetch(import.meta.env.VITE_TURSO_API_URL || '/api/db', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'ping' }) });
        if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { code: 'unavailable' });
      } else await getDoc(doc(db,'settings','general'));
      if (import.meta.env.DEV) console.log("Firebase connection successful");
      return true;
    } catch (error) {
      console.error("Firebase connection error:", error);
      let errorMessage = "فشل الاتصال بقاعدة البيانات.";
      
      if (error.code === 'permission-denied') {
        errorMessage = "خطأ في الصلاحيات: تأكد من إعدادات قواعد الأمان في Firebase Console.";
      } else if (error.code === 'unavailable') {
        errorMessage = "خدمة Firebase غير متاحة حالياً.";
      } else if (error.code === 'not-found') {
        errorMessage = "لم يتم العثور على قاعدة البيانات.";
      } else {
        errorMessage = friendlyMessage(error.message);
      }
      
      setFirebaseError(errorMessage);
      return false;
    } finally {
      setIsConnecting(false);
    }
  }, []);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    // الوضع الصارم: القواعد بتمنع القراءة قبل تسجيل الدخول، فاختبار الاتصال
    // بيتأجل لحد ما الموظف يدخل (أخطاء الاتصال هتظهر في شاشة الدخول نفسها).
    if (REQUIRE_REAL_AUTH) return;
    testFirebaseConnection();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- مقصود: التأثير ده بيشتغل على التغيير في القيم المذكورة بس (إضافة الباقي بتسبب إعادة تحميل/حلقات)
  }, []);

  const retryConnection = async () => {
    await testFirebaseConnection();
  };

  // مراقبة حالة الاتصال بالإنترنت
  // 🛠️ FIX (نقطة #3): كان فيه بنية تحتية كاملة لـ "المزامنة لما الاتصال
  // يرجع" (offlineDB, syncManager, قائمة انتظار) لكن ولا عملية إضافة/تعديل/
  // حذف واحدة في التطبيق فعليًا بتستخدمها - كل الكتابات بتروح مباشرة لـ
  // Firestore وتفشل بصمت لو الاتصال مقطوع، والبيانات بتضيع. المؤشر
  // "متصل/غير متصل" في الواجهة كان بيوهم المستخدم إن في حماية حقيقية.
  // لحد ما نوصّل كل شاشات الكتابة فعليًا بنظام المزامنة (شغل كبير محتاج
  // اختبار دقيق لكل شاشة على حدة)، الأصح دلوقتي إننا نكون صريحين وننبّه
  // المستخدم بوضوح وقت انقطاع النت بدل ما نسيبه يفتكر إن حفظه هيتأجل تلقائيًا.
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncManager.syncAll().then(result => {
        if (result.synced > 0) {
          showSuccess(`تمت مزامنة ${result.synced} عملية`);
        }
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
      showWarning(
        "أنت غير متصل بالإنترنت الآن. أي عملية إضافة أو تعديل أو حذف ستفشل ولن تُحفظ تلقائياً حتى يعود الاتصال، فمن فضلك استنى قبل المتابعة.",
        "انقطع الاتصال بالإنترنت"
      );
    };
    
    window.addEventListener('online', handleOnline); 
    window.addEventListener('offline', handleOffline);
    
    syncManager.startAutoSync();
    
    onMessageListener().then(payload => {
      showInfo(payload.notification.body, payload.notification.title);
    });
    
    const handleNavigateToLowStock = (e) => {
      setLowStockItems(e.detail);
      setCurrentView('lowstock');
      setIsMobileOpen(false);
    };
    
    const handleNavigateToTickets = () => {
      setCurrentView('tickets');
      setIsMobileOpen(false);
    };
    
    const handleNavigateToReports = () => {
      setCurrentView('reports');
      setIsMobileOpen(false);
    };
    
    const handleCreateTransferFromLowStock = () => {
      setCurrentView('transfers');
      setIsMobileOpen(false);
    };
    
    window.addEventListener('navigateToLowStock', handleNavigateToLowStock);
    window.addEventListener('navigateToTickets', handleNavigateToTickets);
    window.addEventListener('navigateToReports', handleNavigateToReports);
    window.addEventListener('createTransferFromLowStock', handleCreateTransferFromLowStock);
    
    return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('navigateToLowStock', handleNavigateToLowStock);
        window.removeEventListener('navigateToTickets', handleNavigateToTickets);
        window.removeEventListener('navigateToReports', handleNavigateToReports);
        window.removeEventListener('createTransferFromLowStock', handleCreateTransferFromLowStock);
    };
  }, []);

  const handleNavigateToInventory = (view = 'inventory') => {
  setCurrentView(view);
  setIsMobileOpen(false);
};

  // 🔀 تنقل مطلوب من البحث السريع / المساعد / مركز المهام
  useEffect(() => onNavigate((view) => {
    if (!view) return;
    setCurrentView(view);
    setIsMobileOpen(false);
  }), []);

  const handleGenerateInvoiceFromTicket = (ticket) => {
    // 🛠️ FIX: كان بيتم تجاهل بيانات التذكرة بالكامل (العميل، قطع الغيار)
    // ومجرد الانتقال لشاشة نقطة البيع فاضية - يعني الكاشير كان مضطر
    // يدخل كل حاجة يدوي تاني من الأول. دلوقتي بننقل البيانات فعليًا.
    setPendingTicketInvoice(ticket);
    setCurrentView('transactions');
    showSuccess(`تم تجهيز فاتورة للتذكرة ${ticket.ticketNumber} - راجع بيانات العميل وقطع الغيار في نقطة البيع`);
  };
  
  useEffect(() => {
    const initAuth = async () => {
       try {
           await initAppCheck(); // مقفول إلا لو VITE_APPCHECK_SITE_KEY متضبط
           await initFirebaseAuth();
           // الوضع الصارم: بنرجّع المستخدم المحفوظ بس لو جلسة Firebase الحقيقية
           // لسه شغالة ولنفس الموظف، وإلا لازم يسجل دخول من جديد.
           if (REQUIRE_REAL_AUTH) {
             const saved = loadUserFromStorage();
             if (saved && isRealSession() && (auth.currentUser.uid === saved.id || auth.currentUser.uid === saved.authUid)) {
               setAppUser(saved);
             } else if (saved) {
               clearUserFromStorage();
             }
           }
       } catch(e) {
           console.error("Firebase Auth Initialization Failed", e);
       } finally {
           setFbReady(true);
       }
    };
    initAuth();
  }, []);

  // 🔄 صلاحيات/فرع/مركز الموظف بتتحدّث من السيرفر (أول ما يفتح وكل 5 دقايق) — قبل كده أي تعديل من
  // الأدمن (صلاحية جديدة، تغيير الفرع) مكانش بيتطبق غير لما الموظف يخرج ويدخل تاني
  useEffect(() => {
    if (!rawAppUser?.id || !fbReady) return undefined;
    const KEYS = ['name', 'role', 'permissions', 'assignedWarehouseId', 'maintenanceCenter', 'limits', 'isDisabled'];
    const refresh = async () => {
      try {
        const snap = await getDoc(doc(db, 'employees', rawAppUser.id));
        if (!snap.exists()) return;
        const fresh = snap.data();
        setAppUser((u) => {
          if (!u || u.id !== rawAppUser.id) return u;
          const changed = KEYS.some((k) => JSON.stringify(fresh[k] ?? null) !== JSON.stringify(u[k] ?? null));
          if (!changed) return u;
          const next = { ...u, ...Object.fromEntries(KEYS.filter((k) => k in fresh).map((k) => [k, fresh[k]])) };
          saveUserToStorage(next);
          return next;
        });
      } catch { /* أوفلاين: نكمل بالمحفوظ */ }
    };
    refresh();
    const t = setInterval(refresh, 5 * 60 * 1000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- مرة لكل دخول
  }, [rawAppUser?.id, fbReady]);

  // ⏱️ مهام الخلفية (نقل تقييمات العملاء للتذاكر...) — بعد ما السيستم يفتح بثواني
  useEffect(() => {
    if (!appUser || !fbReady) return undefined;
    const t = setTimeout(() => { runBackgroundJobs(appUser, systemSettings); }, 5000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- مرة لكل دخول
  }, [appUser?.id, fbReady]);

  // 📊 إرسال عدّاد الاستهلاك كل ربع ساعة (كتابة واحدة) وعند قفل الصفحة
  useEffect(() => {
    if (!appUser) return undefined;
    // ومعاه بنقرا الاستهلاك المشترك (مستند واحد) عشان كل الأجهزة تدخل «وضع التوفير» مع بعض
    const share = () => { readUsageToday().then((d) => setSharedUsage((d.reads || 0) / FREE_LIMITS.reads)).catch(() => {}); };
    const send = () => { flushUsage(appUser).catch(() => {}); share(); };
    const first = setTimeout(share, 20000);
    const iv = setInterval(send, 15 * 60000);
    const onHide = () => { if (document.visibilityState === 'hidden') send(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { clearTimeout(first); clearInterval(iv); document.removeEventListener('visibilitychange', onHide); };
  }, [appUser]);

  // 🔑 حارس التصدير حسب صلاحية الموظف الحالي
  useEffect(() => { setExportGuard(() => hasPerm(appUser, 'exportData')); }, [appUser]);

  // 📦 مخزن طلبات قطع الغيار (إعداد عام) — بيتقري بشكل متزامن من utils/branch
  useEffect(() => {
    const id = systemSettings?.partsRequestWarehouseId || 'main';
    setPartsSourceWarehouse(id, warehouseMap?.[id] || '');
  }, [systemSettings?.partsRequestWarehouseId, warehouseMap]);

  useEffect(() => {
    if (!appUser || !fbReady || firebaseError) return;

    requestNotificationPermission(appUser.id);

    const unsubS = onSnapshot(doc(db, 'settings', 'general'), (d) => {
       if (d.exists()) {
           setSystemSettings(prev => ({...prev, ...d.data()}));
       }
    }, (error) => {
        console.error("Error fetching settings:", error);
        showError("فشل في تحميل الإعدادات");
    });

    const unsubW = onSnapshot(collection(db, 'warehouses'), (s) => {
       const whs = [{id: 'main', name: 'المخزن الرئيسي'}];
       s.docs.forEach(d => {
         const data = d.data();
         // 🛠️ FIX: بعض مستندات المخازن القديمة كان اسمها متخزن جوه
         // managers.name بدل حقل name مباشر - فكانت بتظهر فاضية في كل
         // مكان (الهيدر، طلبات التحويل، قايمة تعيين الموظفين، التصدير).
         // 🛠️ FIX: لو فيه مستند فعلي اسمه main (بيتعمل لما حد يعدّل بيانات المخزن الرئيسي)
         // كان بيتضاف تاني جنب الافتراضي → اختيار مكرر في كل قوايم المخازن وتحذيرات React.
         if (d.id === 'main') { whs[0] = { ...whs[0], ...data, id: 'main', name: data.name || whs[0].name }; return; }
         whs.push({ id: d.id, ...data, name: data.name || data.managers?.name || `فرع (${d.id.slice(0, 6)})` });
       });
       setWarehouses(whs);
       const m = { [NO_BRANCH]: NO_BRANCH_LABEL };
       whs.forEach(w => m[w.id] = w.name); 
       setWarehouseMap(m);
    }, (error) => {
        console.error("Error fetching warehouses:", error);
    });

    return () => { 
        unsubS(); 
        unsubW(); 
    };
  }, [appUser, fbReady, firebaseError]);

  // 🔐 الجلسة انتهت أو اتقفلت من السيرفر (موظف اتوقف / باسورد اتغيّر / عدّى 24 ساعة) → شاشة الدخول
  useEffect(() => {
    if (!DB_IS_TURSO) return undefined;
    const onExpired = () => {
      clearUserFromStorage();
      setAppUser((u) => { if (u) showError('انتهت جلسة الدخول. سجّل دخول تاني.'); return null; });
    };
    const onWriteFailed = (e) => showError(`تعديل اتسجل وقت قطع النت اترفض من السيرفر: ${e.detail?.message || ''} (${(e.detail?.paths || []).slice(0, 2).join('، ')})`);
    window.addEventListener('erp:session-expired', onExpired);
    window.addEventListener('erp:offline-write-failed', onWriteFailed);
    return () => { window.removeEventListener('erp:session-expired', onExpired); window.removeEventListener('erp:offline-write-failed', onWriteFailed); };
  }, []);

  const handleLogout = () => {
     clearUserFromStorage();
     endSession();
     setAppUser(null);
     setCurrentView('dashboard');
     showSuccess("تم تسجيل الخروج");
  };

  // ✨ ميزة جديدة: تسجيل خروج تلقائي بعد فترة خمول (مفيد للأجهزة المشتركة
  // زي كاشير الفروع، عشان الجلسة متفضلش مفتوحة لو حد نسي يعمل تسجيل خروج)
  useEffect(() => {
    const minutes = Number(systemSettings?.autoLogoutMinutes) || 0;
    if (!appUser || minutes <= 0) return;

    // 🛠️ FIX: المؤقت القديم (setTimeout) كان بيتأخر أو بيتوقف لو التبويب في الخلفية أو
    // الجهاز دخل sleep. دلوقتي بنسجّل وقت آخر نشاط وبنفحصه كل 20 ثانية بالساعة الفعلية،
    // وبنفحصه كمان أول ما التبويب يرجع للواجهة - فالخروج بيحصل صح حتى بعد الـ sleep.
    const limitMs = minutes * 60 * 1000;
    const KEY = 'erp_last_activity';
    const touch = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* تجاهل */ } };
    const lastActivity = () => { try { return Number(localStorage.getItem(KEY)) || Date.now(); } catch { return Date.now(); } };
    let fired = false;
    const check = () => {
      if (fired) return;
      if (Date.now() - lastActivity() >= limitMs) {
        fired = true;
        showWarning("تم تسجيل خروجك تلقائيًا بسبب عدم النشاط لفترة طويلة");
        handleLogout();
      }
    };

    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'wheel', 'click'];
    let lastTouch = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch > 1000) { lastTouch = now; touch(); } // نخفف الكتابة في localStorage
    };
    activityEvents.forEach(evt => window.addEventListener(evt, onActivity, { passive: true }));
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    touch();
    const interval = setInterval(check, 20000);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      activityEvents.forEach(evt => window.removeEventListener(evt, onActivity));
    };
  }, [appUser, systemSettings?.autoLogoutMinutes]);

  const openProfileView = (user) => {
      setViewedUser(user);
      setCurrentView('user_profile');
      setIsMobileOpen(false);
  };

  // 🆕 لو الرابط فيه ?resetToken=، نعرض شاشة تحديد كلمة سر جديدة بدل أي
  // حاجة تانية - قبل حتى شاشة تسجيل الدخول العادية.
  const resetToken = new URLSearchParams(window.location.search).get('resetToken');
  if (resetToken) {
    return (
      <React.Suspense fallback={<PageLoadingFallback />}>
        <ResetPasswordScreen
          token={resetToken}
          onDone={() => {
            const url = new URL(window.location.href);
            url.searchParams.delete('resetToken');
            window.history.replaceState({}, '', url.toString());
            window.location.reload();
          }}
        />
      </React.Suspense>
    );
  }

  // 🆕 صفحة "تابع تذكرتك" (?track=<token>) - عامة من غير تسجيل دخول
  const trackToken = new URLSearchParams(window.location.search).get('track');
  if (trackToken) {
    return (
      <React.Suspense fallback={<PageLoadingFallback />}>
        <PublicTrackPage token={trackToken} />
      </React.Suspense>
    );
  }

  // 🆕 رابط تقييم العميل (?rate=<ticketId>&k=<token>) - صفحة عامة من غير تسجيل دخول
  const rateParams = new URLSearchParams(window.location.search);
  if (rateParams.get('rate') && rateParams.get('k')) {
    return (
      <React.Suspense fallback={<PageLoadingFallback />}>
        <PublicRatingPage ticketId={rateParams.get('rate')} token={rateParams.get('k')} />
      </React.Suspense>
    );
  }

  // 📝 صفحة حجز الصيانة للعملاء (?book=1) - عامة من غير تسجيل دخول
  if (rateParams.get('book')) {
    return (
      <React.Suspense fallback={<PageLoadingFallback />}>
        <PublicBookingPage source={rateParams.get('src') || ''} />
      </React.Suspense>
    );
  }

  if (!appUser) {
    return (
      <>
        <LoginScreen 
          fbReady={fbReady} 
          onLoginSuccess={(user) => {
            setAppUser(user);
            saveUserToStorage(user);
          }} 
          systemSettings={systemSettings} 
          notify={notify}
          onRetry={retryConnection}
          isConnecting={isConnecting}
          firebaseError={firebaseError}
        />
        <div className="fixed top-6 left-6 z-[200] flex flex-col gap-2">
          {notifications.map(n => (
             <div 
               key={n.id} 
               className={`p-4 rounded-xl shadow-lg text-white font-bold text-xs flex items-center gap-2 border-l-4 ${
                 n.type === 'error' || n.type === 'warn' 
                   ? 'bg-rose-600 border-rose-800' 
                   : n.type === 'success' 
                   ? 'bg-emerald-600 border-emerald-800'
                   : 'bg-blue-600 border-blue-800'
               }`}
             >
                {n.type === 'error' || n.type === 'warn' 
                  ? <AlertTriangle size={16} className="text-white"/> 
                  : <CheckCircle2 size={16} className="text-white"/>
                }
                {n.msg}
             </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <ThemeProvider>
      <div className={`flex h-screen bg-slate-50 dark:bg-slate-900 font-sans overflow-hidden text-right selection:bg-teal-100 dark:selection:bg-teal-900 transition-colors duration-200`} dir="rtl">

        {/* 🤖 اسأل السيستم: زر عائم (خارج المحتوى عشان position:fixed يفضل ثابت) */}
        <React.Suspense fallback={null}>
          <AskAssistant appUser={appUser} warehouses={warehouses} systemSettings={systemSettings} hideLauncher={currentView === 'transactions'} />
          <CommandPalette appUser={appUser} warehouses={warehouses} />
        </React.Suspense>
        
        {/* منطقة الإشعارات */}
        <div className="fixed top-6 left-6 z-[200] flex flex-col gap-2">
          {notifications.map(n => (
             <div 
               key={n.id} 
               className={`p-4 rounded-xl shadow-lg text-white font-bold text-xs flex items-center gap-2 border-l-4 animate-in slide-in-from-left-5 ${
                 n.type === 'error' || n.type === 'warn' 
                   ? 'bg-rose-600 border-rose-800' 
                   : n.type === 'success' 
                   ? 'bg-emerald-600 border-emerald-800'
                   : 'bg-blue-600 border-blue-800'
               }`}
             >
                {n.type === 'error' || n.type === 'warn' 
                  ? <AlertTriangle size={16} className="text-white"/> 
                  : <CheckCircle2 size={16} className="text-white"/>
                }
                {n.msg}
             </div>
          ))}
        </div>

        {/* مؤشر التحميل العالمي */}
        {globalLoading && (
           <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[300] flex items-center justify-center">
              <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-xl flex flex-col items-center gap-3 font-bold text-teal-700 dark:text-teal-400">
                 <Loader2 className="w-8 h-8 animate-spin" /> 
                 <span className="text-sm">جاري المعالجة...</span>
              </div>
           </div>
        )}

        {/* القائمة الجانبية للموبايل */}
        {isMobileOpen && (
          <div 
            className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden backdrop-blur-sm transition-opacity" 
            onClick={() => setIsMobileOpen(false)} 
          />
        )}
        
        {/* Sidebar */}
        <aside className={`fixed lg:static inset-y-0 right-0 z-50 w-64 bg-gradient-to-b from-slate-900 to-slate-800 dark:from-slate-950 dark:to-slate-900 text-slate-300 flex flex-col shadow-2xl transition-transform duration-300 ease-in-out print:hidden ${
          isMobileOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}>
          <div className="h-16 flex items-center px-6 border-b border-slate-700 bg-slate-950/50">
             <div className="flex items-center gap-3">
               <div className="p-1.5 bg-teal-600 rounded-lg text-white shadow-lg">
                 <Package size={18}/>
               </div>
               <span className="font-black text-white truncate">{systemSettings.systemName}</span>
             </div>
          </div>
          
          <nav className="p-3 flex-1 overflow-y-auto custom-scrollbar" aria-label="القائمة الرئيسية">
            {(() => {
              const P = appUser.permissions || {};
              const isAdmin = appUser.role === 'admin';
              const has = (perm) => isAdmin || !perm || !!P[perm];
              const settingsPerms = ['viewSettings', 'manageSettings', 'editSystemSettings', 'editInvoiceTemplate', 'manageTechniciansList', 'manageFeesAndCategories', 'manageProductModels', 'manageFaultCodes', 'manageMaintenanceCenters', 'manageBranchesList'];
              // 🧭 القائمة متقسّمة مجموعات بتتطوي، وكل موظف بيشوف اللي يخصه بس
              const GROUPS = [
                { id: 'daily', label: 'الشغل اليومي', items: [
                  { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard, ok: has('viewDashboard') },
                  { id: 'transactions', label: 'نقطة البيع', icon: Receipt, ok: has('viewPOS') },
                  { id: 'tickets', label: 'تذاكر الصيانة', icon: MessageSquare, ok: has('manageTickets') },
                  { id: 'my_tickets', label: 'تذاكري', icon: Wrench, ok: has('myTickets') },
                  { id: 'center_portal', label: 'بوابة المركز', icon: Building2, ok: has('centerPortal') },
                  { id: 'callcenter', label: 'الكول سنتر', icon: PhoneCall, ok: has('manageTickets') },
                ] },
                { id: 'stock', label: 'المخزون', items: [
                  { id: 'inventory', label: 'إدارة المخزون', icon: Package, ok: has('viewInventory') },
                  // الموظف «مالوش مخزن» بيشوف التحويلات (طلباته بس) عشان يتابعها
                  { id: 'transfers', label: 'التحويلات المخزنية', icon: ArrowRightLeft, ok: has('viewTransfers') || P.requestPartsOnly === true },
                  { id: 'lowstock', label: 'النواقص', icon: AlertOctagon, ok: has('viewLowStock') },
                  { id: 'returns', label: 'المرتجعات', icon: RotateCcw, ok: has('viewReturns') },
                  { id: 'returns_warehouse', label: 'مخزن المرتجعات', icon: RotateCcw, ok: has('viewReturnsWarehouse') },
                ] },
                { id: 'customers', label: 'العملاء والصيانة', items: [
                  { id: 'customers', label: 'سجل العملاء', icon: Users, ok: has('viewCustomers') },
                  { id: 'tech_hub', label: 'الفنيين والزيارات', icon: HardHat, ok: has('techHub') },
                  { id: 'network', label: 'شبكة المراكز والضمان', icon: Network, ok: has('viewNetwork') },
                  { id: 'warranty_alerts', label: 'تنبيهات الضمان', icon: ShieldCheck, ok: has('viewReports') },
                  { id: 'knowledge', label: 'قاعدة المعرفة', icon: Brain, ok: has('knowledgeHub') },
                ] },
                { id: 'money', label: 'الحسابات والتقارير', items: [
                  { id: 'invoices', label: 'أرشيف الفواتير', icon: FileText, ok: has('viewInvoices') },
                  { id: 'finance', label: 'الملف المالي', icon: Wallet, ok: has('viewFinance') },
                  { id: 'accounts_hub', label: 'المشتريات والجرد والخزنة', icon: Truck, ok: has('accountsHub') },
                  { id: 'reports', label: 'التقارير', icon: History, ok: has('viewReports') },
                  ...(DB_IS_TURSO ? [{ id: 'extras', label: 'تقارير الفروع والعمولات', icon: History, ok: true }] : []),
                ] },
                { id: 'admin', label: 'الإدارة', items: [
                  { id: 'users', label: 'الموظفين والصلاحيات', icon: UserCog, ok: has('manageUsers') },
                  { id: 'warehouses', label: 'الفروع', icon: Store, ok: has('manageWarehouses') },
                  { id: 'settings', label: 'الإعدادات', icon: Settings, ok: isAdmin || settingsPerms.some((k) => P[k]) },
                  { id: 'security', label: 'الأمان والنسخ الاحتياطي', icon: ShieldCheck, ok: has('securityCenter') },
                ] },
              ].map((g) => ({ ...g, items: g.items.filter((i) => i.ok) })).filter((g) => g.items.length);
              const single = GROUPS.length === 1;
              return GROUPS.map((g) => {
                const active = g.items.some((i) => i.id === currentView);
                const open = single || active || !collapsedNav[g.id];
                return (
                  <div key={g.id} className="mb-2">
                    {!single && (
                      <button type="button" aria-expanded={open} onClick={() => toggleNavGroup(g.id)}
                        className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-bold text-slate-500 hover:text-slate-300 tracking-wide">
                        <span>{g.label}</span>
                        <ChevronDown size={13} className={`transition-transform ${open ? '' : 'rotate-90'}`} />
                      </button>
                    )}
                    {open && (
                      <div className="space-y-0.5">
                        {g.items.map((item) => {
                          const on = currentView === item.id;
                          return (
                            <button key={item.id} aria-current={on ? 'page' : undefined}
                              onClick={() => { setCurrentView(item.id); setIsMobileOpen(false); }}
                              className={`w-full px-3 py-2 rounded-lg flex items-center gap-3 transition-colors font-bold text-sm ${on ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}>
                              <item.icon size={17} className={on ? 'text-white' : 'opacity-70'} />
                              <span className="flex-1 text-right truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </nav>
          
          {/* ملف المستخدم في sidebar */}
          <div className="p-3 border-t border-slate-700 bg-slate-900/50">
             <button 
               onClick={() => openProfileView(appUser)} 
               className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-slate-800 transition-colors mb-2 text-right group"
             >
               <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center font-black text-white text-sm shadow-lg">
                 {appUser.name?.charAt(0) || appUser.email?.charAt(0)}
               </div>
               <div className="flex-1 overflow-hidden">
                 <p className="text-sm font-bold text-white truncate">{appUser.name || appUser.email}</p>
                 <p className="text-[11px] text-slate-400 truncate group-hover:text-teal-300 transition-colors">
                   {appUser.role === 'admin' ? 'مدير النظام' : USER_ROLES.find(r => r.key === appUser.role)?.label || 'موظف'}
                 </p>
               </div>
            </button>
            
            {/* 📱 تثبيت السيستم كتطبيق على الموبايل أو الكمبيوتر */}
            <InstallAppButton variant="sidebar" />

            {/* أزرار الحساب في صف واحد (كانت 4 أزرار كبيرة واخدة نص القائمة) */}
            <div className="grid grid-cols-3 gap-1.5 mt-1">
              <button onClick={() => setDarkMode(!darkMode)} title={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'} aria-label={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
                className="h-9 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 flex items-center justify-center gap-1 text-[11px] font-bold">
                {darkMode ? <Sun size={15} /> : <Moon size={15} />}<span>{darkMode ? 'فاتح' : 'داكن'}</span>
              </button>
              <button onClick={() => setShowChangePass(true)} title="تغيير كلمة السر" aria-label="تغيير كلمة السر"
                className="h-9 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 flex items-center justify-center gap-1 text-[11px] font-bold">
                <KeyRound size={15} /><span>الباسورد</span>
              </button>
              <button onClick={handleLogout} title="خروج" aria-label="خروج"
                className="h-9 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white flex items-center justify-center gap-1 text-[11px] font-bold">
                <LogOut size={15} /><span>خروج</span>
              </button>
            </div>
          </div>
        </aside>

        {showChangePass && <ChangeMyPassword appUser={appUser} onClose={() => setShowChangePass(false)} />}

        {/* المحتوى الرئيسي */}
        <div className="flex-1 flex flex-col min-w-0 relative">
          {/* Header */}
          <header className="h-16 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between px-6 sticky top-0 z-10 print:hidden shadow-sm">
            <div className="flex items-center gap-3">
              <button aria-label="فتح القائمة" onClick={() => setIsMobileOpen(true)} className="lg:hidden p-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md">
                <Menu size={20}/>
              </button>
              <h2 className="font-bold text-slate-800 dark:text-white text-sm hidden sm:block">
                {currentView === 'dashboard' && 'مرحباً بعودتك '}
                {currentView === 'inventory' && 'إدارة المخزون'}
                {currentView === 'transfers' && 'التحويلات المخزنية'}
                {currentView === 'transactions' && 'نقطة البيع'}
                {currentView === 'customers' && 'إدارة العملاء'}
                {currentView === 'tickets' && 'تذاكر الصيانة'}
                {currentView === 'callcenter' && 'الكول سنتر'}
                {currentView === 'network' && 'شبكة المراكز وقطع الغيار والضمان'}
                {currentView === 'center_portal' && 'بوابة مركز الصيانة'}
                {currentView === 'my_tickets' && 'تذاكري'}
                {currentView === 'tech_hub' && 'الفنيين والزيارات'}
                {currentView === 'accounts_hub' && 'المشتريات والجرد والخزنة'}
                {currentView === 'knowledge' && 'قاعدة المعرفة والتحليلات الذكية'}
                {currentView === 'security' && 'الأمان والنسخ الاحتياطي'}
                {currentView === 'extras' && 'تقارير الفروع والعمولات والضمان'}
                {currentView === 'invoices' && 'أرشيف الفواتير'}
                {currentView === 'reports' && 'التقارير'}
                {currentView === 'finance' && 'الملف المالي'}
                {currentView === 'lowstock' && 'النواقص'}
                {currentView === 'warranty_alerts' && 'تنبيهات الضمان'}
                {currentView === 'settings' && 'الإعدادات المركزية'}
                {currentView === 'warehouses' && 'إدارة الفروع'}
                {currentView === 'users' && 'إدارة المستخدمين'}
                {currentView === 'user_profile' && 'الملف الشخصي'}
              </h2>
            </div>
            <div className="flex items-center gap-3 font-bold">
               {/* 🔔 الإشعارات الداخلية */}
               <React.Suspense fallback={null}><NotificationBell appUser={appUser} /></React.Suspense>
               {/* ⌨️ بحث سريع في السيستم كله */}
               <button type="button" onClick={() => window.dispatchEvent(new Event('erp:open-palette'))}
                 className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-teal-600 hover:border-teal-300 transition-colors text-xs print:hidden"
                 aria-label="بحث سريع">
                 <SearchIcon size={14} /> بحث سريع
                 <kbd className="text-[11px] border border-slate-200 dark:border-slate-600 rounded px-1">Ctrl K</kbd>
               </button>
               <button type="button" onClick={() => window.dispatchEvent(new Event('erp:open-palette'))} className="md:hidden p-2 rounded-lg text-slate-500 hover:text-teal-600 print:hidden" aria-label="بحث سريع"><SearchIcon size={18} /></button>
               <div className="flex items-center gap-2" title={isOnline ? '' : 'من غير نت: التعديلات بتتحفظ على الجهاز وبتتبعت لوحدها لما النت يرجع (متقفلش المتصفح بمسح البيانات)'}>
                 <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
                 <span className={`text-[11px] uppercase px-2 py-1 rounded border ${
                   isOnline 
                     ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-800' 
                     : 'bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 border-rose-100 dark:border-rose-800'
                 }`}>
                   {isOnline ? 'متصل' : 'غير متصل'}
                 </span>
               </div>
               <OfflineBadge className="hidden sm:inline-flex" />
               <div className="h-6 w-px bg-slate-200 dark:bg-slate-700"></div>
               <span className="text-sm font-bold text-teal-600 dark:text-teal-400">{warehouseMap[appUser.assignedWarehouseId]}{appUser.assignedWarehouseId === NO_BRANCH && appUser.permissions?.viewMainWarehouse ? ' · يشوف الرئيسي' : ''}</span>
            </div>
          </header>

          {/* Main Content */}
          <main className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
             <div key={currentView} className="max-w-7xl mx-auto h-full pb-10 print:pb-0 animate-fade-in">
                {REQUIRE_REAL_AUTH && appUser.role === 'admin' && !isRealSession() && (
                  <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold print:hidden">
                    الدخول الآمن (Firebase Auth) غير مفعّل على هذه الجلسة - النظام شغال بالجلسة المجهولة القديمة. راجع FIREBASE_AUTH_MIGRATION.md (نشر الدوال وصلاحية Token Creator) ثم سجّل خروج ودخول من جديد.
                  </div>
                )}
                
                {currentView !== 'security' && <BackupReminder appUser={appUser} systemSettings={systemSettings} onOpen={() => setCurrentView('security')} />}
                {/* 🕘 حضور وانصراف لكل الموظفين (من الموبايل أو الكمبيوتر) — على لوحة التحكم */}
                {currentView === 'dashboard' && appUser.role !== 'admin' && <div className="mb-4"><React.Suspense fallback={null}><AttendanceWidget appUser={appUser} systemSettings={systemSettings} /></React.Suspense></div>}
                {currentView !== 'security' && <UsageWarning appUser={appUser} onOpen={() => setCurrentView('security')} />}
                <QuotaBanner />
                {/* الصفحات المختلفة - كل صفحة بتتحمّل عند الحاجة فقط (React.lazy) */}
                <React.Suspense fallback={<PageLoadingFallback />}>
                {currentView === 'dashboard' && <DashboardView appUser={appUser} warehouses={warehouses} onNavigateToInventory={handleNavigateToInventory} notify={notify} systemSettings={systemSettings} />}
                
                {currentView === 'inventory' && appUser.permissions?.viewInventory && 
                  <InventoryManager appUser={appUser} warehouses={warehouses} notify={notify} setGlobalLoading={setGlobalLoading} warehouseMap={warehouseMap} />
                }
                
                {currentView === 'transfers' && (appUser.permissions?.viewTransfers || appUser.permissions?.requestPartsOnly === true || appUser.role === 'admin') && 
                  <EnhancedTransferManager appUser={appUser} warehouseMap={warehouseMap} notify={notify} setGlobalLoading={setGlobalLoading} />
                }
                
                {currentView === 'transactions' && appUser.permissions?.viewPOS && 
                  <POSManager appUser={appUser} systemSettings={systemSettings} notify={notify} setGlobalLoading={setGlobalLoading} warehouseMap={warehouseMap} prefillFromTicket={pendingTicketInvoice} onConsumeTicketPrefill={() => setPendingTicketInvoice(null)} />
                }
                
                {currentView === 'customers' && appUser.permissions?.viewCustomers && 
                  <EnhancedCustomerManager appUser={appUser} systemSettings={systemSettings} notify={notify} setGlobalLoading={setGlobalLoading} />
                }

                {/* ✅ صفحة إدارة المرتجعات */}
                {currentView === 'returns' && (appUser.permissions?.viewReturns || appUser.role === 'admin') && (
                  <ReturnsManager
                    appUser={appUser}
                    systemSettings={systemSettings}
                    notify={notify}
                    setGlobalLoading={setGlobalLoading}
                    warehouses={warehouses}
                    warehouseMap={warehouseMap}
                  />
                )}
                
                {currentView === 'network' && (appUser.permissions?.viewNetwork || appUser.role === 'admin') && (
                  <NetworkHub appUser={appUser} systemSettings={systemSettings} />
                )}
                {currentView === 'my_tickets' && (appUser.permissions?.myTickets || appUser.role === 'admin') && (
                  <MyTickets appUser={appUser} systemSettings={systemSettings} warehouses={warehouses} />
                )}
                {currentView === 'tech_hub' && (appUser.permissions?.techHub || appUser.role === 'admin') && (
                  <TechHub appUser={appUser} systemSettings={systemSettings} />
                )}
                {currentView === 'accounts_hub' && (appUser.permissions?.accountsHub || appUser.role === 'admin') && (
                  <AccountsHub appUser={appUser} systemSettings={systemSettings} />
                )}
                {currentView === 'knowledge' && (appUser.permissions?.knowledgeHub || appUser.role === 'admin') && (
                  <KnowledgeHub appUser={appUser} systemSettings={systemSettings} warehouses={warehouses} />
                )}
                {currentView === 'extras' && DB_IS_TURSO && (
                  <ExtrasHub appUser={appUser} systemSettings={systemSettings} warehouseMap={warehouseMap} />
                )}
                {currentView === 'security' && (appUser.permissions?.securityCenter || appUser.role === 'admin') && (
                  <SecurityCenter appUser={appUser} systemSettings={systemSettings} />
                )}
                {currentView === 'center_portal' && (appUser.permissions?.centerPortal || appUser.role === 'admin') && (
                  <CenterPortal appUser={appUser} systemSettings={systemSettings} warehouses={warehouses} />
                )}

                {currentView === 'callcenter' && (appUser.permissions?.manageTickets || appUser.role === 'admin') && (
                  <CallCenterView appUser={appUser} systemSettings={systemSettings} />
                )}

                {currentView === 'tickets' && appUser.permissions?.manageTickets && 
                  <EnhancedTicketManager appUser={appUser} systemSettings={systemSettings} notify={notify} setGlobalLoading={setGlobalLoading} warehouseMap={warehouseMap} onGenerateInvoice={handleGenerateInvoiceFromTicket} />
                }
                
               {currentView === 'invoices' && appUser.permissions?.viewInvoices && 
                  <InvoicesManager 
                     appUser={appUser}
                     systemSettings={systemSettings}
                     notify={notify}
                     setGlobalLoading={setGlobalLoading}
                  />
                }

                {/* ✅ صفحة مخزن المرتجعات */}
{currentView === 'returns_warehouse' && (appUser.permissions?.viewReturnsWarehouse || appUser.role === 'admin') && (
  <ReturnsWarehouseManager
    appUser={appUser}
    notify={notify}
    setGlobalLoading={setGlobalLoading}
  />
)}

                {currentView === 'reports' && appUser.permissions?.viewReports && 
                  <ReportsManager notify={notify} appUser={appUser} systemSettings={systemSettings} warehouseMap={warehouseMap} />
                }

                {currentView === 'finance' && (appUser.permissions?.viewFinance || appUser.role === 'admin') && 
                  <FinanceManager appUser={appUser} systemSettings={systemSettings} />
                }
                
                {currentView === 'lowstock' && appUser.permissions?.viewLowStock && (
                  <>
                    <StockForecastPanel appUser={appUser} warehouseMap={warehouseMap} />
                    <LowStockView lowStockItems={lowStockItems} appUser={appUser} warehouseMap={warehouseMap} systemSettings={systemSettings} />
                  </>
                )}

                {currentView === 'warranty_alerts' && (appUser.permissions?.viewReports || appUser.role === 'admin') && 
                  <WarrantyAlertsView systemSettings={systemSettings} appUser={appUser} />
                }
                
                {currentView === 'settings' && (appUser.role === 'admin' || 
                  appUser.permissions?.viewSettings || 
                  appUser.permissions?.manageSettings ||
                  appUser.permissions?.editSystemSettings ||
                  appUser.permissions?.editInvoiceTemplate ||
                  appUser.permissions?.manageTechniciansList ||
                  appUser.permissions?.manageFeesAndCategories ||
                  appUser.permissions?.manageProductModels ||
                  appUser.permissions?.manageFaultCodes ||
                  appUser.permissions?.manageMaintenanceCenters ||
                  appUser.permissions?.manageBranchesList) && 
                  <SettingsManager 
                     systemSettings={systemSettings}
                     setSettings={setSystemSettings}
                     notify={notify}
                     setGlobalLoading={setGlobalLoading}
                     appUser={appUser}
                  />
                }
                
                {currentView === 'warehouses' && appUser.role === 'admin' && 
                  <EnhancedWarehouseManager warehouses={warehouses} appUser={appUser} notify={notify} setGlobalLoading={setGlobalLoading} />
                }
                
                {currentView === 'users' && appUser.role === 'admin' && 
                  <EnhancedUserManagement appUser={appUser} warehouses={warehouses} notify={notify} setGlobalLoading={setGlobalLoading} onViewProfile={openProfileView} systemSettings={systemSettings} />
                }
                
                {currentView === 'user_profile' && 
                  <EmployeeProfileView userToView={viewedUser} warehouseMap={warehouseMap} />
                }

                {/* رسالة عدم الصلاحية */}
                {currentView !== 'dashboard' && 
                 currentView !== 'user_profile' && 
                 !['inventory','transfers','transactions','customers','invoices','tickets','callcenter','network','center_portal','my_tickets','tech_hub','accounts_hub','knowledge','security','extras','reports','finance','lowstock','settings','warehouses','users'].includes(currentView) && 
                 appUser.role !== 'admin' && 
                 !appUser.permissions?.[`view${currentView.charAt(0).toUpperCase() + currentView.slice(1)}`] && (
                  <div className="flex flex-col items-center justify-center h-96 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <Shield size={64} className="text-slate-300 dark:text-slate-600 mb-4 opacity-50"/>
                    <h2 className="text-xl font-bold mb-2">عذراً، لا تملك صلاحية الوصول</h2>
                    <p className="text-sm">هذه الصفحة غير متاحة لدورك الحالي</p>
                  </div>
                )}
                </React.Suspense>
             </div>
          </main>
        </div>
      </div>
    </ThemeProvider>
  );
}

// تحديث InvoicesManager مع فلاتر متقدمة
