import React, { useState, useMemo } from 'react';
import { viewWarehouseOf } from '../../utils/branch';
import { DB_IS_TURSO } from '../../utils/serverSession';
import {
  Package,
  Receipt,
  AlertTriangle,
  AlertOctagon,
  Wallet,
  Calendar,
  CalendarDays,
  CalendarRange,
  Activity,
  Award,
  Layers,
  BarChart3,
  Calculator,
  Clock,
  Flame,
  TrendingDown,
  TrendingUp,
  Wrench
} from 'lucide-react';
import { AdvancedCharts } from '../common/AdvancedCharts';
import { LiveBadge } from '../common/LiveBadge';
import { AnimatedNumber } from '../common/AnimatedNumber';
import { ActionCenter } from '../ai/ActionCenter';
import { MorningBrief } from '../ai/MorningBrief';
import { NewRequestsBanner } from '../ai/NewRequestsBanner';
import { buildActionItems } from '../../ai/actionCenter';
import { analyzePool, expectedByType, riskOf } from '../../ai/ticketPredict';
import { LoadingSkeleton } from '../common/LoadingSkeleton';
import { TICKET_STATUSES, TICKET_TERMINAL_STATUSES } from '../../constants/tickets';
import { useLiveSources } from '../../hooks/useLiveSources';
import { useSalesAggregates } from '../../hooks/useSalesAggregates';
import { getDashboardWidgetConfig } from '../../utils/dashboardHelpers';
import { formatDate } from '../../utils/format';
import {
  buildInventoryStats, buildReturnsStats, buildSalesSeries, buildSalesStats, buildTicketStats,
  buildTransferStats, canSeeWarehouse, countBy, startOfDay, addDays, topProductsFrom, ticketWarehouseOf,
  buildMaintenanceStats, ticketPartsAsTxs, buildPartsOut, addMaintenanceToSeries, pctChange
} from '../../utils/liveStats';
import { getTicketSLAInfo } from '../../utils/ticketHelpers';

const DAY = 24 * 60 * 60 * 1000;
const SOURCE_LABELS = { aggregates: 'إجماليات السنة', ticketsOpen: 'التذاكر المفتوحة', ticketsRecent: 'التذاكر الحديثة', inventory: 'المخزون', transactions: 'المبيعات', activity: 'النشاطات', tickets: 'التذاكر', transfers: 'التحويلات', returns: 'المرتجعات' };

// 🎨 أرقام موحّدة (نفس شكل الأرقام على كل الأجهزة، مهما كانت لغة المتصفح)
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
/** @param {Record<string, any>} props */
const NumAnim = ({ value, suffix = '' }) => <AnimatedNumber value={value} format={fmt} suffix={suffix} />;

// بطاقة مؤشر واحدة بشكل موحّد: عنوان + رقم + سطر توضيح. اللون بس للحالات اللي محتاجة انتباه.
const TONES = {
  neutral: { box: 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700', icon: 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300', value: 'text-slate-900 dark:text-white' },
  accent: { box: 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700', icon: 'bg-teal-50 text-teal-600 dark:bg-teal-900/40 dark:text-teal-300', value: 'text-slate-900 dark:text-white' },
  warn: { box: 'bg-amber-50/60 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800/60', icon: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300', value: 'text-amber-700 dark:text-amber-300' },
  danger: { box: 'bg-rose-50/60 dark:bg-rose-900/10 border-rose-200 dark:border-rose-800/60', icon: 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300', value: 'text-rose-600 dark:text-rose-300' },
};
/** @param {Record<string, any>} props */
const Kpi = ({ label, icon: Icon, value, suffix = '', note, tone = 'neutral', onClick, badge }) => {
  const t = TONES[tone] || TONES.neutral;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`group w-full h-full text-right rounded-2xl border p-4 transition-all ${t.box} ${onClick ? 'hover:border-teal-300 dark:hover:border-teal-600 hover:shadow-md cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 leading-5">{label}</p>
        {Icon && <span className={`shrink-0 grid place-items-center w-8 h-8 rounded-lg ${t.icon}`}><Icon size={16} /></span>}
      </div>
      <p className={`mt-2 text-[1.65rem] leading-none font-black tabular-nums tracking-tight ${t.value}`} dir="ltr" style={{ textAlign: 'right' }}>
        <NumAnim value={value} />{suffix && <span className="text-sm font-bold text-slate-400 dark:text-slate-500 ms-1">{suffix}</span>}
      </p>
      <div className="mt-2 min-h-[18px] flex items-center gap-1.5 flex-wrap">
        {badge}
        {note && <span className="text-[11px] text-slate-500 dark:text-slate-400">{note}</span>}
      </div>
    </Tag>
  );
};
/** @param {Record<string, any>} props */
const Trend = ({ pct }) => (pct === null || pct === undefined ? null : (
  <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-black ${pct >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'}`} dir="ltr">
    {pct >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}{pct > 0 ? '+' : ''}{pct}%
  </span>
));
/** @param {Record<string, any>} props */
const Section = ({ title, icon: Icon, hint, children, cols = 'lg:grid-cols-4' }) => (
  <section className="anim-up">
    <div className="flex items-center justify-between mb-3 px-1">
      <h3 className="flex items-center gap-2 text-sm font-black text-slate-700 dark:text-slate-200">
        {Icon && <Icon size={16} className="text-teal-600 dark:text-teal-400" />}{title}
      </h3>
      {hint && <span className="text-[11px] text-slate-400 dark:text-slate-500">{hint}</span>}
    </div>
    <div className={`grid grid-cols-2 md:grid-cols-3 ${cols} gap-3`}>{children}</div>
  </section>
);
/** @param {Record<string, any>} props */
const Panel = ({ title, icon: Icon, right, children, className = '' }) => (
  <div className={`bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700 p-5 ${className}`}>
    <div className="flex items-center justify-between gap-2 mb-4">
      <h3 className="flex items-center gap-2 font-black text-slate-800 dark:text-white">
        {Icon && <Icon size={18} className="text-teal-600 dark:text-teal-400" />}{title}
      </h3>
      {right}
    </div>
    {children}
  </div>
);


/** @param {Record<string, any>} props */
export function DashboardView({ appUser, warehouses, onNavigateToInventory, systemSettings }) {
  const [dateRange, setDateRange] = useState('week');
  const [selectedWarehouse, setSelectedWarehouse] = useState('all');
  const [chartType, setChartType] = useState('sales');

  const isScoped = !(appUser?.role === 'admin' || appUser?.permissions?.viewAllWarehouses);
  const scopeWarehouse = viewWarehouseOf(appUser);
  const warehouseName = (id) => warehouses.find(w => w.id === id)?.name || id;

  // 🎛️ تخصيص الداشبورد: ترتيب وإظهار/إخفاء العناصر حسب إعدادات المستخدم
  const widgetConfig = useMemo(() => getDashboardWidgetConfig(appUser), [appUser]);
  const isWidgetVisible = (id) => {
    const w = widgetConfig.find(x => x.id === id);
    if (!w || !w.visible) return false;
    if (w.permission && !(appUser.role === 'admin' || appUser.permissions?.[w.permission])) return false;
    return true;
  };

  // 📡 اشتراكات لحظية: أي بيع/تذكرة/تحويل جديد بيظهر في الأرقام والرسوم فوراً من غير تحديث.
  // لتقليل القراءات: الاشتراك اللحظي على آخر 34 يوم بس (يغطي اليوم/الأسبوع/الشهر)،
  // وإجماليات الشهور اللي فاتت (السنة) بتيجي من السيرفر كأرقام مجمّعة (useSalesAggregates)
  // بدل ما نقرأ آلاف الفواتير. التذاكر: المفتوحة كلها + المنشأة آخر 34 يوم فقط.
  // sinceMs بيتقرّب لأول اليوم عشان الاشتراك ميتعادش كل ثانية.
  const dayStart = startOfDay(new Date()).getTime();
  const specs = useMemo(() => {
    /** @type {any[]} */
    const s = [
      { key: 'inventory', collection: 'inventory', wheres: isScoped ? [['warehouseId', '==', scopeWarehouse]] : [] },
      { key: 'transactions', collection: 'transactions', timeField: 'timestamp', sinceMs: dayStart - 34 * DAY, max: 5000 },
      { key: 'activity', collection: 'activity_logs', timeField: 'timestamp', sinceMs: dayStart - 30 * DAY, max: 20, soft: true }
    ];
    if (appUser?.role === 'admin' || appUser?.permissions?.manageTickets) {
      s.push({ key: 'ticketsOpen', collection: 'tickets', openPool: true, wheres: [['status', 'not-in', TICKET_TERMINAL_STATUSES]] });
      s.push({ key: 'ticketsRecent', collection: 'tickets', timeField: 'createdAt', sinceMs: dayStart - 34 * DAY, max: 5000 });
      // 🔧 التذاكر اللي اتحرّكت (دفعة أو قطعة اتصرفت) حتى لو معمولة من زمان — عشان فلوس الصيانة والقطع اللي خرجت
      s.push({ key: 'ticketsTouched', collection: 'tickets', timeField: 'updatedAt', sinceMs: dayStart - 34 * DAY, max: 5000 });
    }
    if (appUser?.role === 'admin' || appUser?.permissions?.viewTransfers) {
      s.push({ key: 'transfers', collection: 'transfers', timeField: 'createdAt', sinceMs: dayStart - 90 * DAY, max: 1000 });
    }
    if (appUser?.role === 'admin' || appUser?.permissions?.viewReturns) {
      s.push({ key: 'returns', collection: 'returns', timeField: 'createdAt', sinceMs: dayStart - 90 * DAY, max: 1000 });
    }
    return s;
  }, [appUser, isScoped, scopeWarehouse, dayStart]);

  const { data, errors, loading, updatedAt, truncated } = useLiveSources(specs, !!appUser);
  const aggWarehouse = isScoped ? scopeWarehouse : (selectedWarehouse !== 'all' ? selectedWarehouse : null);
  const agg = useSalesAggregates(aggWarehouse, !!appUser);

  // فلترة المخازن (على العميل عشان نتجنب Composite Indexes)
  const inScope = (wid) => (isScoped ? canSeeWarehouse(appUser, wid) : (selectedWarehouse === 'all' || wid === selectedWarehouse));
  // التذاكر على Turso السيرفر بيرجّع المسموح بس (فرعك + اللي عليك كفني/مركز + اللي عملتها) — فلترة الفرع هنا
  // كانت بتصفّر لوحة مركز الصيانة «بدون فرع»
  const ticketInScope = (t) => (isScoped && DB_IS_TURSO ? true : inScope(ticketWarehouseOf(t)));
  const txs = useMemo(() => (data.transactions || []).filter(t => inScope(t.warehouseId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.transactions, selectedWarehouse, isScoped, appUser]);
  const tickets = useMemo(() => {
    const byId = new Map();
    [...(data.ticketsOpen || []), ...(data.ticketsRecent || [])].forEach(t => byId.set(t.id, t));
    return [...byId.values()].filter(ticketInScope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.ticketsOpen, data.ticketsRecent, selectedWarehouse, isScoped, appUser]);
  // كل التذاكر اللي ممكن يكون عليها فلوس اتقبضت أو قطع اتصرفت في الفترة (من غير تكرار)
  const moneyTickets = useMemo(() => {
    const byId = new Map();
    [...(data.ticketsOpen || []), ...(data.ticketsRecent || []), ...(data.ticketsTouched || [])].forEach(t => byId.set(t.id, t));
    return [...byId.values()].filter(ticketInScope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.ticketsOpen, data.ticketsRecent, data.ticketsTouched, selectedWarehouse, isScoped, appUser]);
  const maint = useMemo(() => buildMaintenanceStats(moneyTickets), [moneyTickets]);
  const ticketTxs = useMemo(() => ticketPartsAsTxs(moneyTickets), [moneyTickets]);
  const partsOut = useMemo(() => buildPartsOut(txs, ticketTxs), [txs, ticketTxs]);
  const transfers = useMemo(() => (data.transfers || []).filter(t => inScope(t.fromWarehouseId) || inScope(t.toWarehouseId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.transfers, selectedWarehouse, isScoped, appUser]);
  const returns = useMemo(() => (data.returns || []).filter(r => inScope(r.fromWarehouse)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.returns, selectedWarehouse, isScoped, appUser]);

  // تغيير المخزن المختار بيفلتر محلياً بدون إعادة الاشتراك (عشان منقرأش المبيعات من الأول)
  const inv = useMemo(() => buildInventoryStats((data.inventory || []).filter(i => inScope(i.warehouseId)), warehouseName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.inventory, warehouses, selectedWarehouse]);
  const sales = useMemo(() => buildSalesStats(txs), [txs]);
  // آخر 12 شهر = 11 شهر سابق (إجماليات من السيرفر) + الشهر الحالي (من الاشتراك اللحظي)
  const monthlySeries = useMemo(() => {
    const cur = { ...buildSalesSeries(txs, 'year').slice(-1)[0], maintenance: maint.monthToDate };
    const past = agg.months.map(m => ({ name: m.key, sales: m.total, maintenance: m.maintenance || 0, returns: 0, net: m.total }));
    return [...past, cur];
  }, [txs, agg.months, maint.monthToDate]);
  // 🔧 فواتير نقطة البيع + فلوس الصيانة المقبوضة على التذاكر
  const yearTotal = useMemo(() => monthlySeries.reduce((sum, m) => sum + m.sales + (m.maintenance || 0), 0), [monthlySeries]);
  const salesSeries = useMemo(() => (dateRange === 'year' ? monthlySeries : addMaintenanceToSeries(buildSalesSeries(txs, dateRange), moneyTickets, dateRange)), [txs, dateRange, monthlySeries, moneyTickets]);
  // القطعة اللي اتصرفت على تذكرة واتفوترت بعدين بتيجي من التذكرة بس (متتعدش مرتين)
  const posOnlyTxs = useMemo(() => txs.map(t => (Array.isArray(t.items) && t.items.some(i => i?.stockDeducted)
    ? { ...t, items: t.items.filter(i => !i?.stockDeducted), itemName: undefined } : t)), [txs]);
  const topProducts = useMemo(() => topProductsFrom([...posOnlyTxs, ...ticketTxs].filter(t => {
    const d = t.timestamp?.toDate ? t.timestamp.toDate() : new Date(t.timestamp);
    const days = dateRange === 'day' ? 0 : dateRange === 'week' ? 6 : 29; // أقصى مدى لأفضل المنتجات 30 يوم (نافذة اللحظي)
    return d >= addDays(startOfDay(new Date()), -days);
  }), 10, 'qty'), [posOnlyTxs, ticketTxs, dateRange]);
  const ticketStats = useMemo(() => buildTicketStats(tickets, {
    isOverdue: (t) => getTicketSLAInfo(t, systemSettings?.ticketSLA)?.level === 'overdue',
    statusLabel: (s) => TICKET_STATUSES.find(x => x.value === s)?.label || s,
    terminal: TICKET_TERMINAL_STATUSES
  }), [tickets, systemSettings]);
  const openByStatus = useMemo(() => countBy(
    (data.ticketsOpen || []).filter(ticketInScope),
    t => t.status, st => TICKET_STATUSES.find(x => x.value === st)?.label || st
  ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [data.ticketsOpen, selectedWarehouse, isScoped, appUser]);
  const transferStats = useMemo(() => buildTransferStats(transfers, warehouseName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transfers, warehouses]);
  const returnStats = useMemo(() => buildReturnsStats(returns), [returns]);

  // ⚠️ الإنذار المبكر: المدة المعتادة لكل نوع جهاز من التذاكر اللي خلصت آخر 34 يوم
  const atRisk = useMemo(() => {
    const expected = expectedByType(analyzePool(tickets));
    return tickets
      .map((t) => ({ ticket: t, risk: riskOf(t, { expectedMs: expected(t), slaHours: systemSettings?.ticketSLA }) }))
      .filter((x) => x.risk?.level === 'high')
      .sort((a, b) => b.risk.score - a.risk.score);
  }, [tickets, systemSettings]);

  // ✅ مركز المهام: من نفس البيانات اللحظية (مفيش قراءات زيادة)
  const actionItems = useMemo(() => {
    const has = (p) => appUser?.role === 'admin' || appUser?.permissions?.[p] === true;
    return buildActionItems({
      tickets, transfers, returns, transactions: txs, lowStock: inv.lowStock,
      isOverdue: (t) => getTicketSLAInfo(t, systemSettings?.ticketSLA)?.level === 'overdue',
      atRisk,
    }, { tickets: has('manageTickets'), transfers: has('viewTransfers'), returns: has('viewReturns'), invoices: has('viewInvoices'), lowStock: has('viewLowStock') });
  }, [tickets, transfers, returns, txs, inv, systemSettings, appUser, atRisk]);

  const stats = {
    totalItems: inv.totalQty,
    itemsCount: inv.skuCount,
    totalValue: inv.totalValue,
    lowStockCount: inv.lowStock.length,
    lowStockZero: inv.lowStock.filter((i) => (Number(i.quantity) || 0) <= 0).length,
    salesToday: sales.today + maint.today,
    salesTrend: pctChange(sales.today + maint.today, sales.yesterday + maint.yesterday),
    salesWeek: sales.week + maint.week,
    // 🛠️ كان آخر 30 يوم (رقم مختلف عن عمود الشهر في الرسم وعن تقرير الشهر) — بقى الشهر الحالي من أوله
    salesMonth: sales.monthToDate + maint.monthToDate,
    salesYear: yearTotal,
    avgInvoice: sales.avgInvoice,
    topProducts,
    categoryDistribution: inv.byCategory,
    warehouseDistribution: inv.byWarehouse
  };
  const recentActivities = data.activity || [];
  const errorList = [...Object.entries(errors).filter(([, v]) => v), ...(agg.error ? [['aggregates', agg.error]] : [])];
  const rangeLabel = { day: 'اليوم (بالساعة)', week: 'آخر 7 أيام', month: 'آخر 30 يوم', year: 'آخر 12 شهر' }[dateRange];

  const handleStatClick = (type) => {

    if (type === 'inventory') {
      onNavigateToInventory('inventory');
    }

    if (type === 'lowstock') {
      onNavigateToInventory('lowstock');
    }

    if (type === 'tickets') {
      onNavigateToInventory('tickets');
    }

    if (type === 'sales') {
      onNavigateToInventory('reports');
    }

  };

  if (loading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton type="card" count={4} />
        <LoadingSkeleton type="table" count={3} />
      </div>
    );
  }

  const periodLabel = { day: 'اليوم', week: 'آخر 7 أيام', month: 'آخر 30 يوم', year: 'آخر 12 شهر' }[dateRange];
  const topRangeLabel = dateRange === 'day' ? 'اليوم' : dateRange === 'week' ? 'آخر 7 أيام' : 'آخر 30 يوم';
  const show = (id) => isWidgetVisible(id);
  // «3 فواتير · 1,200 ج صيانة» — عشان يبان الرقم جاي منين
  const splitNote = (invoices, maintenance) => `${fmt(invoices)} فاتورة${maintenance ? ` · ${fmt(Math.round(maintenance))} ج صيانة` : ''}`;
  const salesKpis = [
    show('salesToday') && <Kpi key="st" label="مبيعات اليوم" icon={Receipt} tone="accent" value={stats.salesToday} suffix="ج" badge={<Trend pct={stats.salesTrend} />} note={splitNote(sales.todayCount, maint.today)} />,
    show('salesWeek') && <Kpi key="sw" label="آخر 7 أيام" icon={CalendarDays} value={stats.salesWeek} suffix="ج" note={splitNote(sales.weekCount, maint.week)} />,
    show('salesMonth') && <Kpi key="sm" label="الشهر الحالي" icon={CalendarRange} value={stats.salesMonth} suffix="ج" note={splitNote(sales.monthToDateCount, maint.monthToDate)} />,
    show('salesMonth') && <Kpi key="po" label="قطع خرجت الشهر ده" icon={Package} value={partsOut.monthToDate.qty} note={`${fmt(partsOut.monthToDate.fromTickets)} تذاكر · ${fmt(partsOut.monthToDate.fromPos)} فواتير`} />,
    show('salesYear') && <Kpi key="sy" label="آخر 12 شهر" icon={BarChart3} value={stats.salesYear} suffix="ج" note="فواتير + صيانة" />,
    show('avgInvoice') && <Kpi key="ai" label="متوسط الفاتورة" icon={Calculator} value={stats.avgInvoice} suffix="ج" note="آخر 7 أيام · من غير الضمان" />,
  ].filter(Boolean);
  const ticketKpis = [
    show('ticketsToday') && <Kpi key="tt" label="تذاكر جديدة اليوم" icon={Wrench} tone="accent" value={ticketStats.today} onClick={() => handleStatClick('tickets')} />,
    show('ticketsWeek') && <Kpi key="tw" label="آخر 7 أيام" icon={CalendarDays} value={ticketStats.week} note="تذكرة جديدة" />,
    show('ticketsMonth') && <Kpi key="tm" label="آخر 30 يوم" icon={CalendarRange} value={ticketStats.month} note="تذكرة جديدة" />,
    show('ticketsWaiting') && <Kpi key="tq" label="مستنية موافقة" icon={Clock} tone={ticketStats.waitingApproval > 0 ? 'warn' : 'neutral'} value={ticketStats.waitingApproval} note="العميل على التكلفة" onClick={() => handleStatClick('tickets')} />,
    show('ticketsHighPriority') && <Kpi key="th" label="أولوية عالية" icon={Flame} tone={ticketStats.highPriority > 0 ? 'warn' : 'neutral'} value={ticketStats.highPriority} note="مفتوحة" onClick={() => handleStatClick('tickets')} />,
    show('ticketsSLA') && <Kpi key="ts" label="متأخرة عن الـ SLA" icon={AlertTriangle} tone={ticketStats.overdueSLA > 0 ? 'danger' : 'neutral'} value={ticketStats.overdueSLA} note="عدّت المدة المحددة" onClick={() => handleStatClick('tickets')} />,
  ].filter(Boolean);
  const stockKpis = [
    show('totalItems') && <Kpi key="qi" label="إجمالي القطع" icon={Package} value={stats.totalItems} note="مجموع الكميات" onClick={() => handleStatClick('inventory')} />,
    show('itemsCount') && <Kpi key="ic" label="عدد الأصناف" icon={Layers} value={stats.itemsCount || 0} note="صنف مختلف" onClick={() => handleStatClick('inventory')} />,
    show('inventoryValue') && <Kpi key="iv" label="قيمة المخزون" icon={Wallet} value={stats.totalValue} suffix="ج" note="الكمية × سعر البيع" />,
    show('lowStock') && <Kpi key="ls" label="نواقص تحتاج طلب" icon={AlertOctagon} tone={stats.lowStockCount > 0 ? 'danger' : 'neutral'} value={stats.lowStockCount} onClick={() => handleStatClick('lowstock')}
      note={stats.lowStockCount > 0 ? `${fmt(stats.lowStockZero)} خلصان · ${fmt(stats.lowStockCount - stats.lowStockZero)} قرّب يخلص` : 'كله فوق حد الطلب'} />,
  ].filter(Boolean);

  const maxTopQty = Math.max(1, ...stats.topProducts.map((p) => p.qty || 0));
  const topProductsPanel = show('topProducts') ? (
    <Panel title="أكتر المنتجات خروجاً" icon={Award} right={<span className="text-[11px] text-slate-400">{topRangeLabel}</span>} className="h-full">
      {stats.topProducts.length === 0 ? (
        <p className="text-center text-sm text-slate-400 dark:text-slate-500 py-10">مفيش مبيعات في الفترة دي</p>
      ) : (
        <ol className="space-y-3">
          {stats.topProducts.slice(0, 6).map((p, idx) => (
            <li key={idx}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs font-black text-slate-400 tabular-nums w-4 shrink-0">{idx + 1}</span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate" title={p.name}>{p.name}</span>
                </span>
                <span className="text-sm font-black tabular-nums text-slate-900 dark:text-white shrink-0" dir="ltr">{fmt(p.qty)} <span className="text-[11px] font-bold text-slate-400">قطعة</span></span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                  <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.max(4, (p.qty / maxTopQty) * 100)}%` }} />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {fmt(p.revenue)} ج{p.warrantyQty > 0 ? ` · ${fmt(p.warrantyQty)} ضمان` : ''}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  ) : null;

  const CHART_TABS = [
    { id: 'sales', label: 'المبيعات' },
    { id: 'tickets', label: 'التذاكر' },
    { id: 'inventory', label: 'المخزون' },
    { id: 'operations', label: 'التحويلات والمرتجعات' },
  ];
  const chartsPanel = show('charts') ? (
    <Panel title="التحليلات" icon={BarChart3} className="h-full" right={
      <div role="tablist" className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
        {CHART_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={chartType === t.id} onClick={() => setChartType(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${chartType === t.id ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}>
            {t.label}
          </button>
        ))}
      </div>
    }>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {chartType === 'sales' && (
          <>
            <AdvancedCharts data={salesSeries} series={[{ key: 'sales', name: 'فواتير', color: '#0d9488' }, { key: 'maintenance', name: 'صيانة', color: '#6366f1' }, { key: 'returns', name: 'المرتجعات', color: '#e11d48' }]} type="line" title={`المبيعات والمرتجعات — ${rangeLabel}`} height={280} />
            <AdvancedCharts data={monthlySeries} series={[{ key: 'net', name: 'صافي المبيعات', color: '#0d9488' }]} type="bar" title="صافي المبيعات الشهري — آخر 12 شهر" height={280} />
          </>
        )}
        {chartType === 'tickets' && (
          <>
            <AdvancedCharts data={ticketStats.perDay} type="line" title="تذاكر جديدة يومياً — آخر 30 يوم" height={280} />
            <AdvancedCharts data={openByStatus} type="bar" title="التذاكر المفتوحة حسب الحالة" height={280} />
            <AdvancedCharts data={ticketStats.byPriority} type="bar" title="التذاكر حسب الأولوية" height={280} />
          </>
        )}
        {chartType === 'inventory' && (
          <>
            <AdvancedCharts data={stats.categoryDistribution} type="bar" title="القطع حسب التصنيف" height={280} />
            <AdvancedCharts data={stats.warehouseDistribution} type="bar" title="القطع حسب المخزن" height={280} />
          </>
        )}
        {chartType === 'operations' && (
          <>
            <AdvancedCharts data={transferStats.byStatus} type="bar" title="التحويلات حسب الحالة — آخر 90 يوم" height={280} />
            <AdvancedCharts data={transferStats.perDay} type="line" title="طلبات التحويل يومياً — آخر 30 يوم" height={280} />
            <AdvancedCharts data={returnStats.byStatus} type="bar" title="المرتجعات حسب الحالة — آخر 90 يوم" height={280} />
            <AdvancedCharts data={returnStats.byReason} type="bar" title="المرتجعات حسب السبب" height={280} />
          </>
        )}
      </div>
    </Panel>
  ) : null;

  const activityPanel = show('recentActivity') ? (
    <Panel title="آخر النشاطات" icon={Activity}>
      {recentActivities.length === 0 ? (
        <p className="text-center text-sm text-slate-400 dark:text-slate-500 py-6">مفيش نشاطات حديثة</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-700 max-h-80 overflow-y-auto custom-scrollbar -mx-1">
          {recentActivities.map((act) => (
            <li key={act.id} className="flex items-start gap-3 px-1 py-2.5">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{act.action}</p>
                  <p className="text-[11px] text-slate-400 shrink-0">{formatDate(act.timestamp)}</p>
                </div>
                {act.details && <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{act.details}</p>}
                {act.userName && <p className="text-[11px] font-bold text-teal-700 dark:text-teal-400 mt-0.5">{act.userName}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  ) : null;

  const PERIODS = [{ id: 'day', label: 'اليوم' }, { id: 'week', label: 'أسبوع' }, { id: 'month', label: 'شهر' }, { id: 'year', label: 'سنة' }];

  return (
    <div className="space-y-6 text-right">
      {/* ===== رأس الصفحة ===== */}
      <div className="anim-up flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white">لوحة المؤشرات</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1"><Calendar size={13} />{new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <span className="text-slate-300">•</span>
            <span>{selectedWarehouse === 'all' ? (isScoped ? warehouseName(scopeWarehouse) : 'كل المخازن') : warehouseName(selectedWarehouse)}</span>
            <LiveBadge updatedAt={updatedAt} loading={loading} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isScoped && (
            <select aria-label="المخزن"
              className="h-9 border border-slate-200 dark:border-slate-700 px-3 rounded-xl text-sm font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
              value={selectedWarehouse} onChange={e => setSelectedWarehouse(e.target.value)}>
              <option value="all">كل المخازن</option>
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <div role="radiogroup" aria-label="فترة الرسوم" className="flex h-9 items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/70 dark:border-slate-700">
            {PERIODS.map((p) => (
              <button key={p.id} role="radio" aria-checked={dateRange === p.id} onClick={() => setDateRange(p.id)}
                className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${dateRange === p.id ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorList.length > 0 && (
        <div className="bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded-2xl p-4 text-rose-700 dark:text-rose-300 text-sm font-bold flex items-start gap-2">
          <AlertTriangle size={20} className="shrink-0 mt-0.5" />
          <div>
            {errorList.map(([k, v]) => (
              <p key={k}>تعذّر تحميل «{SOURCE_LABELS[k] || k}»: {v}</p>
            ))}
            {agg.indexUrl && appUser?.role === 'admin' && (
              <a href={agg.indexUrl} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs">اعمل الـ Index الناقص بضغطة (Firebase Console)</a>
            )}
            <p className="text-xs mt-1 font-normal">باقي الأقسام بتشتغل عادي.</p>
          </div>
        </div>
      )}
      {Object.entries(truncated || {}).some(([, v]) => v) && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-3 text-amber-800 dark:text-amber-300 text-xs font-bold">
          عدد السجلات وصل للحد الأقصى للعرض الحي، فالأرقام ممكن تكون ناقصة للفترات الأقدم. استخدم صفحة التقارير للتفاصيل الكاملة.
        </div>
      )}

      {(appUser?.role === 'admin' || appUser?.permissions?.manageTickets) && <NewRequestsBanner />}
      {(appUser?.role === 'admin' || appUser?.permissions?.manageTickets) && (
        <MorningBrief tickets={tickets} transactions={txs} atRiskCount={atRisk.length}
          overdueCount={actionItems.find((i) => i.id === 'overdue')?.count || 0} systemSettings={systemSettings} userName={appUser?.name} />
      )}
      <ActionCenter items={actionItems} loading={loading} />

      {/* ===== المؤشرات (الظهور حسب تخصيص الداشبورد لكل مستخدم) ===== */}
      {salesKpis.length > 0 && <Section title="المبيعات" icon={Receipt} hint="فواتير نقطة البيع + الفلوس المقبوضة على تذاكر الصيانة" cols="lg:grid-cols-6">{salesKpis}</Section>}
      {ticketKpis.length > 0 && <Section title="الصيانة" icon={Wrench} cols="lg:grid-cols-6">{ticketKpis}</Section>}
      {stockKpis.length > 0 && <Section title="المخزون" icon={Package} hint="لحظي">{stockKpis}</Section>}

      {(chartsPanel || topProductsPanel) && (
        <div className={`grid grid-cols-1 gap-6 anim-up ${chartsPanel && topProductsPanel ? 'xl:grid-cols-3' : ''}`}>
          {chartsPanel && <div className={topProductsPanel ? 'xl:col-span-2' : ''}>{chartsPanel}</div>}
          {topProductsPanel && <div>{topProductsPanel}</div>}
        </div>
      )}
      {activityPanel && <div className="anim-up">{activityPanel}</div>}
      <p className="sr-only">الفترة المختارة: {periodLabel}</p>
    </div>
  );
}
