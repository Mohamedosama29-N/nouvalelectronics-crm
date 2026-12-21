import React, { useState, useEffect, useRef, useCallback } from 'react';
import { viewWarehouseOf } from '../../utils/branch';
import {
  collection, getDocs, query, where, orderBy, limit, startAfter, getAggregateFromServer, sum, count
} from 'firebase/firestore';
import { txAmount } from '../../utils/money';
import {
  AlertTriangle,
  Download,
  Printer,
  History,
  Loader2,
  ChevronDown,
  RefreshCcw,
  FileSpreadsheet as FileSpreadsheetIcon
} from 'lucide-react';
import { AdvancedCharts } from '../common/AdvancedCharts';
import { LoadingSkeleton } from '../common/LoadingSkeleton';
import { USER_ROLES } from '../../constants/roles';
import { TICKET_STATUSES } from '../../constants/tickets';
import { db } from '../../firebase/config';
import { friendlyMessage, showError, showSuccess } from '../../utils/alerts';
import { exportToCSV, exportToExcel } from '../../utils/exportUtils';
import { formatDate } from '../../utils/format';
import { exportToPDF } from '../../utils/pdfExport';
import { requirePerm, canDo } from '../../utils/permissions';
import { LiveReportsHub } from './LiveReportsHub';
import { RepairTimeReport } from '../ai/RepairTimeReport';
import { QualityCenter } from '../ai/QualityCenter';
import { useIntent } from '../../hooks/useIntent';
import { MonthlyComparison } from './MonthlyComparison';

/** @param {Record<string, any>} props */
export function ReportsManager({ appUser, systemSettings, warehouseMap = {} }) {
  const [reportsTab, setReportsTab] = useState('live');
  // 🔀 فتح تبويب معيّن من البحث السريع / المساعد
  useIntent('reports-tab', ({ tab }) => setReportsTab(tab || 'live'));
  // 🆕 مركز التصدير الشامل: تصدير Excel لأي مصدر بيانات في السيستم، مش
  // بس المبيعات (اللي كانت الصفحة دي مقتصرة عليها قبل كده)
  const [exportSource, setExportSource] = useState('transactions');
  const [exportingCenter, setExportingCenter] = useState(false);

  const EXPORT_SOURCES = [
    // scopeField: موظف الفرع (من غير viewAllWarehouses) بيصدّر بيانات فرعه بس
    { id: 'transactions', label: 'المبيعات والمعاملات', collection: 'transactions', permission: 'exportTransactions', scopeField: 'warehouseId' },
    { id: 'inventory', label: 'المخزون', collection: 'inventory', permission: 'exportInventoryCSV', scopeField: 'warehouseId' },
    { id: 'customers', label: 'العملاء', collection: 'customers', permission: 'exportCustomersCSV' },
    { id: 'tickets', label: 'تذاكر الصيانة', collection: 'tickets', permission: 'manageTickets', scopeField: 'assignedCenter' },
    { id: 'transfers', label: 'التحويلات المخزنية', collection: 'transfers', permission: 'viewTransfers', scopeFilter: (d, own) => d.fromWarehouseId === own || d.toWarehouseId === own },
    // 🛠️ FIX: كان بيقرا من كوليكشن 'invoices' اللي مش موجود أصلًا (الفواتير متسجلة في transactions)، فالتصدير كان دايمًا فاضي
    { id: 'invoices', label: 'الفواتير', collection: 'transactions', where: [['type', '==', 'sell']], permission: 'viewInvoices', scopeField: 'warehouseId' },
    { id: 'users', label: 'المستخدمين', collection: 'employees', permission: 'viewUsers' }
  ];

  const availableExportSources = EXPORT_SOURCES.filter(s =>
    appUser?.role === 'admin' || appUser?.permissions?.[s.permission]
  );

  // كل مصدر له تحويل أعمدة مناسب لقراءة أسهل في Excel، بدل تصدير الحقول
  // الخام زي ما هي (IDs, timestamps خام...)
  const mapRowForExport = (source, data) => {
    switch (source) {
      case 'inventory':
        return { 'الاسم': data.name || '-', 'السيريال': data.serialNumber || '-', 'الفئة': data.category || '-', 'الكمية': data.quantity ?? 0, 'السعر': data.price ?? 0, 'الحد الأدنى': data.minStock ?? 0, 'المخزن': data.warehouseId || '-' };
      case 'customers':
        return { 'الاسم': data.name || '-', 'الهاتف': data.phone || '-', 'البريد الإلكتروني': data.email || '', 'المحافظة': data.governorate || '', 'المدينة': data.city || '', 'عدد المشتريات': data.totalPurchases || 0 };
      case 'tickets':
        return {
          'رقم التذكرة': data.ticketNumber || '-', 'اسم العميل': data.customerName || '-', 'الهاتف': data.customerPhone || '-',
          'المحافظة': data.governorate || '-', 'المدينة': data.city || '-', 'العنوان': data.customerAddress || '-',
          'الجهاز': data.device || data.deviceType || '-', 'الموديل': data.deviceModel || '-', 'السيريال': data.deviceSerial || '-',
          'وصف العطل الرئيسي': data.mainFaultDescription || '-', 'وصف المشكلة': data.issue || '-',
          'الحالة': TICKET_STATUSES.find(s => s.value === data.status)?.label || data.status,
          'الأولوية': data.priority === 'high' ? 'عالية' : data.priority === 'medium' ? 'متوسطة' : data.priority === 'low' ? 'منخفضة' : (data.priority || '-'),
          'نوع التذكرة': data.ticketType || '-', 'المصدر': data.source || '-', 'حالة الضمان': data.warrantyStatus || '-',
          'الفني المسؤول': data.assignedTechnician || '-', 'مركز الصيانة': data.assignedMaintenanceCenter || '-',
          'التكلفة التقديرية': data.estimatedCost || 0, 'تاريخ التسليم': data.deliveryDate || '-',
          'تاريخ الإنشاء': formatDate(data.createdAt), 'آخر تحديث': formatDate(data.updatedAt), 'ملاحظات': data.notes || '-'
        };
      case 'transfers':
        return { 'من مخزن': data.fromWarehouseId || '-', 'إلى مخزن': data.toWarehouseId || '-', 'الحالة': data.status || '-', 'عدد الأصناف': (data.items || []).length || (data.serialNumber ? 1 : 0), 'تاريخ الطلب': formatDate(data.createdAt) };
      case 'invoices':
        return { 'رقم الفاتورة': data.invoiceNumber || '-', 'العميل': data.customerName || '-', 'الإجمالي': txAmount(data), 'التاريخ': formatDate(data.timestamp || data.createdAt) };
      case 'users':
        return { 'الاسم': data.name || '-', 'البريد الإلكتروني': data.email || '-', 'الدور الوظيفي': USER_ROLES.find(r => r.key === data.role)?.label || data.role, 'الفرع': data.assignedWarehouseId || '-' };
      case 'transactions':
      default:
        return {
          'رقم الفاتورة': data.invoiceNumber || '-', 'التاريخ': formatDate(data.timestamp), 'نوع العملية': data.type === 'sell' ? 'بيع' : data.type === 'return' ? 'مرتجع' : data.type,
          'الصنف': data.itemName || '-', 'العميل': data.customerName || '-', 'الصافي': txAmount(data), 'البائع': data.operator || '-'
        };
    }
  };

  const handleExportCenter = async () => {
    if (!requirePerm(appUser, 'exportReports')) return;
    const sourceDef = EXPORT_SOURCES.find(s => s.id === exportSource);
    if (!sourceDef) return;
    setExportingCenter(true);
    try {
      const seeAllWh = appUser?.role === 'admin' || appUser?.permissions?.viewAllWarehouses;
      const ownWh = viewWarehouseOf(appUser);
      const cons = (sourceDef.where || []).map(([f, op, v]) => where(f, op, v));
      if (!seeAllWh && sourceDef.scopeField) cons.push(where(sourceDef.scopeField, '==', ownWh));
      const snap = await getDocs(cons.length ? query(collection(db, sourceDef.collection), ...cons) : collection(db, sourceDef.collection));
      let docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (!seeAllWh && sourceDef.scopeFilter) docs = docs.filter(d => sourceDef.scopeFilter(d, ownWh));
      const rows = docs.map(d => mapRowForExport(exportSource, d));
      if (rows.length === 0) {
        showError("مفيش بيانات في هذا القسم للتصدير");
      } else if (exportToExcel(rows, `${sourceDef.label}_${new Date().toISOString().split('T')[0]}`, sourceDef.label)) {
        showSuccess(`تم تصدير "${sourceDef.label}" (${rows.length} سجل)`);
      } else {
        showError("حصلت مشكلة في التصدير");
      }
    } catch (e) {
      console.error("Export center error:", e);
      if (e.code === 'permission-denied') {
        showError("خطأ في الصلاحيات: تأكد من إعدادات قواعد الأمان في Firebase");
      } else {
        showError("حصلت مشكلة في تصدير البيانات");
      }
    }
    setExportingCenter(false);
  };

  const [transactions, setTransactions] = useState([]);
  const transactionsRef = useRef([]);
  const lastDocRef = useRef(null); // ref: "تحميل المزيد" لازم يشوف آخر مؤشر فعلي
  const summaryAggRef = useRef(null); // إجمالي/عدد الفترة كلها من السيرفر
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [reportType, setReportType] = useState('all');
  const seeAllWarehouses = appUser?.role === 'admin' || appUser?.permissions?.viewAllWarehouses;
  const ownWarehouse = viewWarehouseOf(appUser);
  // موظف الفرع بيشوف فرعه بس (زي الداشبورد والتقارير الحية)
  const [warehouse, setWarehouse] = useState(seeAllWarehouses ? 'all' : ownWarehouse);
  const [exportFormat, setExportFormat] = useState('csv');
  const [summary, setSummary] = useState({ total: 0, count: 0, avg: 0, min: 0, max: 0 });
  const [chartData, setChartData] = useState([]);
  const [warehouses, setWarehouses] = useState([]);

  useEffect(() => {
    const loadWarehouses = async () => {
      const snap = await getDocs(collection(db, 'warehouses'));
      setWarehouses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    };
    loadWarehouses();
  }, []);

  const canViewTx = canDo(appUser, 'viewTransactions');
  const loadReports = useCallback(async (isNextPage = false) => {
    // 🔐 صلاحية «عرض المعاملات» (كانت متعرّفة ومش متشيّكة)
    if (!canViewTx) {
      setTransactions([]); setLoading(false);
      setError('مش عندك صلاحية «عرض المعاملات» — اطلبها من مدير النظام');
      return;
    }
    setLoading(true);
    setError(null);
    try {
        let q = query(collection(db, 'transactions'), orderBy('timestamp', 'desc'));
        
        if (dateRange.from) {
          const fromDate = new Date(dateRange.from);
          fromDate.setHours(0,0,0,0);
          q = query(q, where('timestamp', '>=', fromDate));
        }
        
        if (dateRange.to) {
          const toDate = new Date(dateRange.to);
          toDate.setHours(23,59,59,999);
          q = query(q, where('timestamp', '<=', toDate));
        }
        
        if (reportType !== 'all') {
          q = query(q, where('type', '==', reportType));
        }

        if (warehouse !== 'all') {
          q = query(q, where('warehouseId', '==', warehouse));
        }

        if (isNextPage && lastDocRef.current) {
           q = query(q, startAfter(lastDocRef.current));
        }
        q = query(q, limit(50));
        
        const snap = await getDocs(q);
        const fetched = snap.docs.map(d => ({ id: d.id, ...d.data() }));

        // 🛠️ FIX: الإجمالي/المتوسط/الأعلى/الأقل والرسم البياني كانوا بيتحسبوا
        // بس من الصفحة اللي اتحمّلت حديثًا (50 عنصر)، فلو المستخدم دوس
        // "تحميل المزيد"، الأرقام كانت بتتصفّر وتتحسب من الصفحة الجديدة
        // بس بدل كل البيانات الظاهرة فعليًا في الجدول. دلوقتي بنجمعهم على
        // كل البيانات المتراكمة (القديمة + الجديدة).
        let allForStats = fetched;
        if (isNextPage) {
           allForStats = [...transactionsRef.current, ...fetched];
        }
        transactionsRef.current = allForStats;
        setTransactions(allForStats);
        
        // 🛠️ FIX: "إجمالي المبيعات" و"عدد المعاملات" كانوا بيتحسبوا من الصفحات اللي اتحملت بس
        // (50 فاتورة)، فأي فترة فيها أكتر من 50 فاتورة كان إجماليها غلط.
        // دلوقتي الإجمالي والعدد من السيرفر على الفترة كلها (استعلام تجميعي واحد)،
        // والأعلى/الأقل والرسم من الفواتير المعروضة.
        const values = allForStats.map(txAmount);
        const loadedTotal = values.reduce((a, b) => a + b, 0);
        let total = loadedTotal;
        let cnt = allForStats.length;
        if (!isNextPage || !summaryAggRef.current) {
          try {
            const cons = [];
            if (dateRange.from) { const f = new Date(dateRange.from); f.setHours(0, 0, 0, 0); cons.push(where('timestamp', '>=', f)); }
            if (dateRange.to) { const t2 = new Date(dateRange.to); t2.setHours(23, 59, 59, 999); cons.push(where('timestamp', '<=', t2)); }
            if (reportType !== 'all') cons.push(where('type', '==', reportType));
            if (warehouse !== 'all') cons.push(where('warehouseId', '==', warehouse));
            const a = (await getAggregateFromServer(query(collection(db, 'transactions'), ...cons), { total: sum('finalTotal'), n: count() })).data();
            summaryAggRef.current = { total: Number(a.total) || 0, count: Number(a.n) || 0 };
          } catch (aggErr) {
            console.warn('report aggregate failed', aggErr);
            summaryAggRef.current = null;
          }
        }
        if (summaryAggRef.current && summaryAggRef.current.count >= allForStats.length) {
          total = summaryAggRef.current.total;
          cnt = summaryAggRef.current.count;
        }

        setSummary({
          total,
          count: cnt,
          avg: cnt > 0 ? total / cnt : 0,
          min: values.length > 0 ? Math.min(...values) : 0,
          max: values.length > 0 ? Math.max(...values) : 0
        });

        const dailyTotals = {};
        allForStats.forEach(t => {
          const date = formatDate(t.timestamp).split(' ')[0];
          dailyTotals[date] = (dailyTotals[date] || 0) + txAmount(t);
        });
        
        setChartData(Object.entries(dailyTotals).map(([date, total]) => ({
          date,
          total
        })).slice(0, 20));

        lastDocRef.current = snap.docs[snap.docs.length - 1] || null;
        setHasMore(snap.docs.length === 50);
    } catch (e) {
        console.error("Error loading reports:", e);
        setError(friendlyMessage(e.message));
        if (e.code === 'permission-denied') {
          showError("خطأ في الصلاحيات: تأكد من إعدادات قواعد الأمان في Firebase");
        } else {
          showError("حصلت مشكلة في تحميل التقارير");
        }
    }
    setLoading(false);
  }, [dateRange, reportType, warehouse, canViewTx]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    lastDocRef.current = null;
    loadReports(false);
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [loadReports]);

  const handleExport = async () => {
    if (!requirePerm(appUser, exportFormat === 'pdf' ? 'exportPDF' : 'exportReports')) return;
    if (!transactions || transactions.length === 0) {
      showError("مفيش بيانات للتصدير");
      return;
    }
    
    try {
      const exportData = transactions.map(t => ({
        'رقم الفاتورة': t.invoiceNumber || '-',
        'التاريخ': formatDate(t.timestamp),
        'نوع العملية': t.type === 'sell' ? 'بيع' : t.type === 'return' ? 'مرتجع' : t.type,
        'الصنف': t.itemName || '-',
        'السيريال': t.serialNumber || '-',
        'العميل': t.customerName || '-',
        'الفني المختص': t.technicianName || '-',
        'الخصم': t.discountAmount || 0,
        'الضريبة': t.taxAmount || 0,
        'الصافي': txAmount(t),
        'البائع': t.operator || '-',
        'المخزن': t.warehouseId || '-'
      }));

      if (exportFormat === 'csv') {
        exportToCSV(exportData, `Sales_Report_${new Date().toISOString().split('T')[0]}`);
        showSuccess("تم تصدير الملف");
      } else if (exportFormat === 'xlsx') {
        exportToExcel(exportData, `Sales_Report_${new Date().toISOString().split('T')[0]}`, 'المبيعات');
        showSuccess("تم تصدير ملف Excel");
      } else if (exportFormat === 'pdf') {
        await exportToPDF(
          exportData,
          'تقرير المبيعات',
          ['رقم الفاتورة', 'التاريخ', 'نوع العملية', 'الصنف', 'العميل', 'الصافي', 'البائع'],
          { summary: [
            { label: 'إجمالي المبيعات', value: `${summary.total.toLocaleString('ar-EG-u-nu-latn')} ج` },
            { label: 'عدد المعاملات', value: String(summary.count) },
            { label: 'متوسط المعاملة', value: `${Math.round(summary.avg).toLocaleString('ar-EG-u-nu-latn')} ج` }
          ] }
        );
        showSuccess("تم تصدير PDF");
      }
    } catch (err) {
      console.error("Export error:", err);
      showError("حصلت مشكلة في التصدير");
    }
  };

  const handlePrint = () => {
    if (!requirePerm(appUser, 'printReports')) return;
    window.print();
  };

  const handleResetFilters = () => {
    setDateRange({ from: '', to: '' });
    setReportType('all');
    setWarehouse(seeAllWarehouses ? 'all' : ownWarehouse);
  };

  const exportCenterPanel = (
    <div className="bg-teal-600 rounded-2xl shadow-sm p-5 text-white mb-6">
      <h2 className="text-lg font-black flex items-center gap-2 mb-1">
        <FileSpreadsheetIcon size={20}/> مركز التصدير
      </h2>
      <p className="text-xs text-white/80 mb-4">صدّر أي قسم من أقسام السيستم كملف Excel كامل بضغطة واحدة</p>
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="border-0 p-2.5 rounded-lg text-sm font-bold bg-white/95 text-slate-800"
          value={exportSource}
          onChange={e => setExportSource(e.target.value)}
        >
          {availableExportSources.map(s => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <button
          onClick={handleExportCenter}
          disabled={exportingCenter || availableExportSources.length === 0}
          className="bg-white text-teal-700 px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-teal-50 disabled:opacity-50 flex items-center gap-2"
        >
          {exportingCenter ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}
          {exportingCenter ? 'جاري التصدير...' : 'تصدير Excel'}
        </button>
      </div>
    </div>
  );

  const tabsBar = (
    <div className="flex gap-2 mb-5 print:hidden" dir="rtl">
      {[['live', 'التقارير الحية لكل الأقسام'], ['quality', 'الجودة والمراكز'], ['repair', 'متوسط وقت الصيانة'], ['log', 'سجل المبيعات والتصدير والمقارنة']]
        .filter(([id]) => (id !== 'repair' && id !== 'quality') || appUser?.role === 'admin' || appUser?.permissions?.manageTickets)
        .map(([id, label]) => (
        <button
          key={id}
          onClick={() => setReportsTab(id)}
          className={`px-4 py-2 rounded-lg text-sm font-bold ${reportsTab === id ? 'bg-teal-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (reportsTab === 'quality') {
    return (
      <>
        {tabsBar}
        <QualityCenter appUser={appUser} warehouses={warehouses} systemSettings={systemSettings} />
      </>
    );
  }

  if (reportsTab === 'repair') {
    return (
      <>
        {tabsBar}
        <RepairTimeReport appUser={appUser} warehouses={warehouses} systemSettings={systemSettings} />
      </>
    );
  }

  if (reportsTab === 'live') {
    return (
      <>
        {tabsBar}
        <LiveReportsHub appUser={appUser} warehouses={warehouses} systemSettings={systemSettings} />
      </>
    );
  }

  if (loading && transactions.length === 0) {
    return (
      <>
        {tabsBar}
        {exportCenterPanel}
        <MonthlyComparison warehouses={seeAllWarehouses ? warehouses : warehouses.filter(w => w.id === ownWarehouse)} lockedWarehouse={seeAllWarehouses ? null : ownWarehouse} />
        <LoadingSkeleton type="table" count={5} />
      </>
    );
  }

  return (
    <>
    {tabsBar}
    {exportCenterPanel}
    <MonthlyComparison warehouses={seeAllWarehouses ? warehouses : warehouses.filter(w => w.id === ownWarehouse)} lockedWarehouse={seeAllWarehouses ? null : ownWarehouse} />
    <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden text-right" dir="rtl">
       <div className="p-5 border-b flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50 dark:bg-slate-900/50">
         <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
           <History className="text-teal-600" size={20}/> سجل المبيعات والتقارير
         </h2>
         <div className="flex flex-wrap items-center gap-3">
             <select
               className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
               value={reportType}
               onChange={e => setReportType(e.target.value)}
             >
               <option value="all">كل المعاملات</option>
               <option value="sell">مبيعات</option>
               <option value="return">مرتجعات</option>
             </select>
             
             <select
               className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
               value={warehouse}
               onChange={e => setWarehouse(e.target.value)}
               disabled={!seeAllWarehouses}
             >
               {seeAllWarehouses && <option value="all">كل المخازن</option>}
               {warehouses.filter(w => seeAllWarehouses || w.id === ownWarehouse).map(w => (
                 <option key={w.id} value={w.id}>{w.name}</option>
               ))}
             </select>
             
             <input
               type="date"
               className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
               value={dateRange.from}
               onChange={e => setDateRange({...dateRange, from: e.target.value})}
               placeholder="من تاريخ"
             />
             <input
               type="date"
               className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
               value={dateRange.to}
               onChange={e => setDateRange({...dateRange, to: e.target.value})}
               placeholder="إلى تاريخ"
             />
             
             <select
               className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
               value={exportFormat}
               onChange={e => setExportFormat(e.target.value)}
             >
               <option value="csv">CSV</option>
               <option value="xlsx">Excel (xlsx)</option>
               <option value="pdf">PDF</option>
             </select>
             
             <button 
               onClick={handleResetFilters}
               className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-3 py-2 rounded-lg text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
               title="إعادة تعيين"
             >
               <RefreshCcw size={14} />
             </button>
             
             <button 
               onClick={handleExport} 
               disabled={transactions.length === 0}
               className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"
             >
                 <Download size={14} /> تصدير
             </button>
             
             <button 
               onClick={handlePrint} 
               disabled={transactions.length === 0}
               className="flex items-center gap-2 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"
             >
                 <Printer size={14} /> طباعة
             </button>
         </div>
       </div>
       
       {error && (
         <div className="p-4 bg-rose-50 dark:bg-rose-900/30 border-b border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-bold flex items-center gap-2">
           <AlertTriangle size={16} />
           خطأ في تحميل البيانات: {error}
         </div>
       )}
       
       {transactions.length > 0 && (
         <div className="grid grid-cols-1 md:grid-cols-5 gap-4 p-4 bg-gradient-to-l bg-teal-50 dark:bg-teal-900/30 border-b">
           <div className="bg-white dark:bg-slate-900 p-3 rounded-xl text-center">
             <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">إجمالي المبيعات</p>
             <p className="text-lg font-black text-teal-600 dark:text-teal-400">{summary.total.toLocaleString('en-US')} ج</p>
           </div>
           <div className="bg-white dark:bg-slate-900 p-3 rounded-xl text-center">
             <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">عدد المعاملات</p>
             <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">{summary.count}</p>
           </div>
           <div className="bg-white dark:bg-slate-900 p-3 rounded-xl text-center">
             <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">متوسط المعاملة</p>
             <p className="text-lg font-black text-purple-600 dark:text-purple-400">{Math.round(summary.avg).toLocaleString('en-US')} ج</p>
           </div>
           <div className="bg-white dark:bg-slate-900 p-3 rounded-xl text-center">
             <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">أعلى معاملة (في المعروض)</p>
             <p className="text-lg font-black text-amber-600 dark:text-amber-400">{summary.max.toLocaleString('en-US')} ج</p>
           </div>
           <div className="bg-white dark:bg-slate-900 p-3 rounded-xl text-center">
             <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">أقل معاملة (في المعروض)</p>
             <p className="text-lg font-black text-slate-600 dark:text-slate-400">{summary.min.toLocaleString('en-US')} ج</p>
           </div>
         </div>
       )}
       
       {chartData.length > 0 && (
         <div className="p-4 border-b">
           <h3 className="font-bold text-sm text-slate-700 dark:text-slate-300 mb-3">تحليل المبيعات</h3>
           <AdvancedCharts 
             data={chartData.map(d => ({ name: d.date, value: d.total }))}
             type="line"
             height={200}
           />
         </div>
       )}
       
       <div className="overflow-x-auto max-h-[70vh] custom-scrollbar">
          <table className="w-full text-right text-xs">
            <thead className="bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 font-bold border-b sticky top-0">
              <tr>
                <th className="p-4">الفاتورة</th>
                <th className="p-4">النوع</th>
                <th className="p-4">المنتجات</th>
                <th className="p-4 text-center">العميل</th>
                <th className="p-4 text-center">الصافي</th>
                <th className="p-4">التاريخ</th>
                <th className="p-4">المخزن</th>
                <th className="p-4">البائع</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 dark:divide-slate-700 font-medium">
              {transactions.length === 0 && !loading ? 
                <tr><td colSpan={8} className="p-8 text-center text-slate-400">مفيش حركات</td></tr> :
                transactions.map(t => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                    <td className="p-4 font-mono font-bold text-teal-600 dark:text-teal-400">{t.invoiceNumber || t.id.slice(0,6)}</td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded-full text-[11px] font-bold ${
                        t.type === 'sell' 
                          ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300' 
                          : t.type === 'return' 
                          ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300' 
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                      }`}>
                        {t.type === 'sell' ? 'بيع' : t.type === 'return' ? 'مرتجع' : t.type}
                      </span>
                    </td>
                    <td className="p-4 max-w-xs leading-relaxed">
                      <p className="font-bold text-slate-800 dark:text-white">{t.itemName}</p>
                      {t.serialNumber && <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-1">{t.serialNumber}</p>}
                    </td>
                    <td className="p-4 text-center">
                       <p className="font-bold text-slate-700 dark:text-slate-300">{t.customerName}</p>
                       {t.technicianName && <p className="text-[11px] text-teal-500 dark:text-teal-400 mt-1">م: {t.technicianName}</p>}
                    </td>
                    <td className="p-4 text-center font-black text-emerald-600 dark:text-emerald-400">{txAmount(t).toLocaleString('en-US')} ج</td>
                    <td className="p-4 text-slate-500 dark:text-slate-400 text-[11px]">{formatDate(t.timestamp)}</td>
                    <td className="p-4 text-slate-500 dark:text-slate-400 text-[11px]">{warehouseMap[t.warehouseId || 'main'] || t.warehouseId || '-'}</td>
                    <td className="p-4 text-slate-500 dark:text-slate-400 text-[11px]">{t.operator}</td>
                  </tr>
                ))
              }
            </tbody>
          </table>
          {hasMore && !loading && transactions.length >= 50 && (
             <div className="p-4 text-center bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700">
                <button 
                  onClick={() => loadReports(true)} 
                  className="text-teal-600 dark:text-teal-400 font-bold text-xs hover:underline flex items-center justify-center gap-1 mx-auto"
                >
                   تحميل المزيد <ChevronDown size={14}/>
                </button>
             </div>
          )}
       </div>
    </div>
    </>
  );
}

// ==========================================================================
// 📦 مدير التحويلات المحسن - مع نظام الموافقة والرفض الكامل
// ==========================================================================
