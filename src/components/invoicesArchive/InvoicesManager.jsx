import React, { useState, useEffect, useCallback, useRef } from 'react';
import { viewWarehouseOf } from '../../utils/branch';
import { NO_BRANCH, NO_BRANCH_LABEL } from '../../utils/branch';
import {
  collection, getDocs, query, where, orderBy, limit, startAfter, doc, runTransaction, serverTimestamp
} from 'firebase/firestore';
import { txAmount, txPaid, txRemaining } from '../../utils/money';
import { requirePerm } from '../../utils/permissions';
import {
  Download
} from 'lucide-react';
import { InvoiceRenderer } from '../pos/InvoiceRenderer';
import { db } from '../../firebase/config';
import { showError, showSuccess } from '../../utils/alerts';
import { exportToExcel } from '../../utils/exportUtils';
import { formatDate } from '../../utils/format';
import { normalizeSearch } from '../../utils/search';
import { isDateLocked, LOCKED_MESSAGE } from '../../utils/periodLock';
import { useIntent } from '../../hooks/useIntent';

/** @param {Record<string, any>} props */
export function InvoicesManager({ systemSettings, appUser }) {
  const [invoices, setInvoices] = useState([]);
  const [search, setSearch] = useState("");
  // 🔀 بحث جاي من البحث السريع (Ctrl+K)
  useIntent('invoice-search', ({ text }) => setSearch(text || ''));
  const [loading, setLoading] = useState(true);
  const [invoiceData, setInvoiceData] = useState(null);
  // ref بدل state: زر "تحميل المزيد" لازم يشوف آخر مؤشر صفحة فعلي (القيمة القديمة كانت بتكرر الصفحة الأولى)
  const lastDocRef = useRef(null);
  const [hasMore, setHasMore] = useState(true);
  
  // فلاتر جديدة
  const [filterCustomerName, setFilterCustomerName] = useState('');
  const [filterInvoiceNumber, setFilterInvoiceNumber] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterPhone, setFilterPhone] = useState('');
  const [filterWarehouse, setFilterWarehouse] = useState('all');
  const [warehouses, setWarehouses] = useState([]);
  const [sortBy, setSortBy] = useState('date');
  const [sortOrder, setSortOrder] = useState('desc');
  // 🆕 تسجيل دفعة إضافية على فاتورة دفعت جزئيًا
  const [payingInvoice, setPayingInvoice] = useState(null);
  const [payAmount, setPayAmount] = useState('');

  const handleAddInvoicePayment = async () => {
    if (!payingInvoice) return;
    const amount = Number(payAmount);
    if (!payAmount || amount <= 0) {
      showError("أدخل مبلغ صحيح");
      return;
    }
    if (amount > payingInvoice.remaining) {
      showError(`المبلغ أكبر من المتبقي (${payingInvoice.remaining.toLocaleString('en-US')} ج)`);
      return;
    }
    if (isDateLocked(payingInvoice.timestamp, systemSettings?.accountingLockDate)) {
      showError(LOCKED_MESSAGE(systemSettings.accountingLockDate));
      return;
    }
    try {
      // 🛠️ قراءة الفاتورة الحالية جوه transaction: لو كاشيرين سجلوا دفعتين في نفس الوقت
      // (أو الشاشة كانت قديمة) مفيش دفعة تضيع ولا المبلغ يتجاوز المتبقي الحقيقي.
      const invRef = doc(db, 'transactions', payingInvoice.id);
      const { newTotalPaid, newRemaining } = await runTransaction(db, async (tx) => {
        const snap = await tx.get(invRef);
        if (!snap.exists()) throw new Error('الفاتورة غير موجودة');
        const inv = snap.data();
        const finalTotal = txAmount(inv);
        const paidNow = txPaid(inv);
        const remainingNow = Math.max(0, finalTotal - paidNow);
        if (amount > remainingNow + 0.01) {
          throw new Error(`المبلغ أكبر من المتبقي الفعلي (${remainingNow.toLocaleString('en-US')} ج)`);
        }
        const totalPaid = paidNow + amount;
        const remaining = Math.max(0, finalTotal - totalPaid);
        tx.update(invRef, {
          totalPaid,
          remaining,
          paymentStatus: remaining > 0.01 ? 'partial' : 'paid',
          paymentHistory: [...(inv.paymentHistory || []), {
            amount,
            method: 'cash',
            date: new Date().toISOString(),
            by: appUser.name || appUser.email || ''
          }],
          // 🆕 عشان الوردية المفتوحة تحسب التحصيل ده في الكاش المتوقع
          lastPaymentAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        return { newTotalPaid: totalPaid, newRemaining: remaining };
      });
      setInvoices(prev => prev.map(inv => inv.id === payingInvoice.id
        ? { ...inv, totalPaid: newTotalPaid, remaining: newRemaining, paymentStatus: newRemaining > 0.01 ? 'partial' : 'paid' }
        : inv));
      showSuccess("تم تسجيل الدفعة");
      setPayingInvoice(null);
      setPayAmount('');
    } catch (e) {
      showError("فشل تسجيل الدفعة: " + e.message);
    }
  };

  // 🛠️ عمود الفرع كان بيعرض الكود الداخلي (b1) بدل اسم الفرع
  const whName = (id) => (id === NO_BRANCH ? NO_BRANCH_LABEL : (warehouses.find((w) => w.id === id)?.name || (id === 'main' ? 'المخزن الرئيسي' : id) || '-'));

  useEffect(() => {
    const loadWarehouses = async () => {
      const snap = await getDocs(collection(db, 'warehouses'));
      // 🛠️ المخزن الرئيسي مش دايماً ليه مستند — كان بيختفي من فلتر الفروع
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (!list.some((w) => w.id === 'main')) list.unshift({ id: 'main', name: 'المخزن الرئيسي' });
      setWarehouses(list);
    };
    loadWarehouses();
  }, []);

  // 🛠️ FIX: كانت الشاشة بتجيب آخر 500 فاتورة مرة واحدة بس (من غير أي
  // تحميل إضافي)، وكل الفلاتر (اسم العميل، رقم الفاتورة، التاريخ) كانت
  // بتشتغل محليًا على الـ 500 دول بس. أي فاتورة أقدم مكانتش تظهر أبدًا
  // مهما دورت عليها. هنا: (1) فلترة التاريخ بقت Firestore query حقيقي
  // بدل التقطيع العشوائي، و(2) ضفنا تحميل صفحات إضافية (تحميل المزيد).
  const loadInvoices = useCallback(async (isNextPage = false) => {
      setLoading(true);
      try {
        let constraints = [
          where("type", "==", "sell"),
          orderBy("timestamp", "desc")
        ];

        if (filterDateFrom) {
          const fromDate = new Date(filterDateFrom);
          fromDate.setHours(0, 0, 0, 0);
          constraints.push(where('timestamp', '>=', fromDate));
        }
        if (filterDateTo) {
          const toDate = new Date(filterDateTo);
          toDate.setHours(23, 59, 59, 999);
          constraints.push(where('timestamp', '<=', toDate));
        }
        
        // ✅ التحكم في البيانات حسب صلاحيات المستخدم
        // إذا كان لديه صلاحية viewAllInvoices أو هو أدمن، يرى كل الفواتير
        const canViewAllInvoices = appUser.role === 'admin' || appUser.permissions?.viewAllInvoices === true;
        
        if (!canViewAllInvoices) {
          constraints.push(where('warehouseId', '==', viewWarehouseOf(appUser)));
        }

        if (isNextPage && lastDocRef.current) {
          constraints.push(startAfter(lastDocRef.current));
        }
        constraints.push(limit(500));
        
        const q = query(collection(db, "transactions"), ...constraints);
        const snap = await getDocs(q);
        const data = snap.docs.map(d => ({
          id: d.id,
          ...d.data()
        }));
        setInvoices(prev => isNextPage ? [...prev, ...data] : data);
        lastDocRef.current = snap.docs[snap.docs.length - 1] || null;
        setHasMore(snap.docs.length === 500);
      } catch(e) {
        console.error(e);
      }
      setLoading(false);
  }, [appUser, filterDateFrom, filterDateTo]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    lastDocRef.current = null;
    loadInvoices(false);
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [loadInvoices]);

  const filtered = invoices.filter(inv => {
    const matchesGlobalSearch = !search || 
      normalizeSearch(inv.invoiceNumber).includes(normalizeSearch(search)) ||
      normalizeSearch(inv.customerName).includes(normalizeSearch(search)) ||
      normalizeSearch(inv.serialNumber).includes(normalizeSearch(search)) ||
      normalizeSearch(inv.phone).includes(normalizeSearch(search));
    
    const matchesCustomerName = !filterCustomerName || 
      normalizeSearch(inv.customerName).includes(normalizeSearch(filterCustomerName));
    
    const matchesInvoiceNumber = !filterInvoiceNumber || 
      normalizeSearch(inv.invoiceNumber).includes(normalizeSearch(filterInvoiceNumber));
    
    const matchesPhone = !filterPhone || 
      normalizeSearch(inv.phone).includes(normalizeSearch(filterPhone));
    
    const matchesWarehouse = filterWarehouse === 'all' || inv.warehouseId === filterWarehouse;
    
    return matchesGlobalSearch && matchesCustomerName && matchesInvoiceNumber && 
           matchesPhone && matchesWarehouse;
  }).sort((a, b) => {
    let comparison = 0;
    if (sortBy === 'date') {
      const dateA = a.timestamp?.toDate ? a.timestamp.toDate() : new Date(a.timestamp);
      const dateB = b.timestamp?.toDate ? b.timestamp.toDate() : new Date(b.timestamp);
      comparison = dateA - dateB;
    } else if (sortBy === 'total') {
      comparison = txAmount(a) - txAmount(b);
    } else if (sortBy === 'customer') {
      comparison = (a.customerName || '').localeCompare(b.customerName || '');
    }
    return sortOrder === 'desc' ? -comparison : comparison;
  });

  // 🆕 إجمالي الفواتير المعروضة بنفس تعريف التقارير والداشبورد (utils/money)
  const filteredTotals = filtered.reduce((acc, inv) => {
    acc.total += txAmount(inv); acc.paid += Math.min(txPaid(inv), txAmount(inv)); acc.remaining += txRemaining(inv);
    return acc;
  }, { total: 0, paid: 0, remaining: 0 });

  if (invoiceData) {
    return (
      <InvoiceRenderer
        data={invoiceData}
        systemSettings={systemSettings}
        onBack={() => setInvoiceData(null)}
      />
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <h2 className="text-2xl font-black">أرشيف الفواتير</h2>

      {/* فلاتر متقدمة */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 bg-white dark:bg-slate-800 p-4 rounded-xl border">
        <div>
          <label className="text-xs font-bold block mb-1">بحث عام</label>
          <input
            className="w-full border p-2 rounded-lg text-sm"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث شامل..."
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">اسم العميل</label>
          <input
            className="w-full border p-2 rounded-lg text-sm"
            value={filterCustomerName}
            onChange={e => setFilterCustomerName(e.target.value)}
            placeholder="اسم العميل"
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">رقم الفاتورة</label>
          <input
            className="w-full border p-2 rounded-lg text-sm font-mono"
            value={filterInvoiceNumber}
            onChange={e => setFilterInvoiceNumber(e.target.value)}
            placeholder="INV-..."
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">رقم الموبايل</label>
          <input
            className="w-full border p-2 rounded-lg text-sm font-mono"
            value={filterPhone}
            onChange={e => setFilterPhone(e.target.value)}
            placeholder="01XXXXXXXXX"
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">من تاريخ</label>
          <input
            type="date"
            className="w-full border p-2 rounded-lg text-sm"
            value={filterDateFrom}
            onChange={e => setFilterDateFrom(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">إلى تاريخ</label>
          <input
            type="date"
            className="w-full border p-2 rounded-lg text-sm"
            value={filterDateTo}
            onChange={e => setFilterDateTo(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">الفرع / المركز</label>
          <select
            className="w-full border p-2 rounded-lg text-sm"
            value={filterWarehouse}
            onChange={e => setFilterWarehouse(e.target.value)}
          >
            <option value="all">كل الفروع</option>
            {warehouses.map(w => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs font-bold block mb-1">ترتيب حسب</label>
          <div className="flex gap-2">
            <select
              className="flex-1 border p-2 rounded-lg text-sm"
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
            >
              <option value="date">التاريخ</option>
              <option value="total">المبلغ</option>
              <option value="customer">العميل</option>
            </select>
            <button
              onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              {sortOrder === 'asc' ? '↑' : '↓'}
            </button>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center">
        <div className="text-sm text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
          <span>{filtered.length} فاتورة{hasMore ? ' (المحمّل لحد دلوقتي)' : ''}</span>
          <span>الإجمالي: <b className="text-slate-800 dark:text-slate-100">{filteredTotals.total.toLocaleString('en-US')} ج</b></span>
          <span>المدفوع: <b className="text-emerald-600">{filteredTotals.paid.toLocaleString('en-US')} ج</b></span>
          <span>المتبقي: <b className="text-amber-600">{filteredTotals.remaining.toLocaleString('en-US')} ج</b></span>
        </div>
        <button
          onClick={() => {
            const exportData = filtered.map(inv => ({
              'رقم الفاتورة': inv.invoiceNumber || '-',
              'التاريخ': formatDate(inv.timestamp),
              'العميل': inv.customerName || '-',
              'الهاتف': inv.phone || '-',
              'الصنف': inv.itemName || '-',
              'السيريال': inv.serialNumber || '-',
              'الصافي': txAmount(inv),
              'المدفوع': txPaid(inv),
              'المتبقي': txRemaining(inv),
              'البائع': inv.operator || '-',
              'المخزن': whName(inv.warehouseId || 'main')
            }));
            if (exportToExcel(exportData, `Invoices_${new Date().toISOString().split('T')[0]}`, 'الفواتير')) {
              showSuccess("تم تصدير ملف Excel");
            } else {
              showError("مفيش بيانات للتصدير");
            }
          }}
          className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1 hover:bg-emerald-700"
        >
          <Download size={14}/> تصدير Excel
        </button>
        <button
          onClick={() => {
            setSearch('');
            setFilterCustomerName('');
            setFilterInvoiceNumber('');
            setFilterPhone('');
            setFilterDateFrom('');
            setFilterDateTo('');
            setFilterWarehouse('all');
          }}
          className="text-xs text-teal-600 hover:underline"
        >
          مسح الفلاتر
        </button>
      </div>

      {loading && <p className="text-center py-8">جاري التحميل...</p>}

      {!loading && (
        <div className="overflow-x-auto bg-white dark:bg-slate-800 rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/50">
              <tr>
                <th className="p-3">رقم الفاتورة</th>
                <th className="p-3">العميل</th>
                <th className="p-3">الهاتف</th>
                <th className="p-3">الإجمالي</th>
                <th className="p-3">حالة الدفع</th>
                <th className="p-3">الخصم</th>
                <th className="p-3">طريقة الدفع</th>
                <th className="p-3">الفرع</th>
                <th className="p-3">التاريخ</th>
                <th className="p-3">عرض</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map(inv => (
                <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/30">
                  <td className="p-3 font-bold font-mono text-teal-600 dark:text-teal-400">
                    {inv.invoiceNumber || inv.id.slice(0,8)}
                    {inv.ticketNumber && (
                      <span className="mr-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 rounded text-[11px] font-bold" title="مرتبطة بتذكرة صيانة">
                        #{inv.ticketNumber}
                      </span>
                    )}
                  </td>
                  <td className="p-3 font-bold">{inv.customerName}</td>
                  <td className="p-3 font-mono" dir="ltr">{inv.phone || '-'}</td>
                  <td className="p-3 font-bold text-emerald-600 dark:text-emerald-400">
                    {txAmount(inv).toLocaleString('en-US')} ج
                  </td>
                  <td className="p-3">
                    {txRemaining(inv) > 0.01 ? (
                      <div className="flex items-center gap-2">
                        <span className="bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap">
                          متبقي {txRemaining(inv).toLocaleString('en-US')} ج
                        </span>
                        <button
                          onClick={() => setPayingInvoice(inv)}
                          className="text-teal-600 dark:text-teal-400 hover:underline text-[11px] font-bold whitespace-nowrap"
                        >
                          + دفعة
                        </button>
                      </div>
                    ) : (
                      <span className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-2 py-1 rounded-lg text-[11px] font-bold">
                        مدفوعة بالكامل
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-rose-500">
                    {inv.discountAmount > 0 ? `${inv.discountAmount.toLocaleString('en-US')} ج` : '-'}
                  </td>
                  <td className="p-3">
                    {inv.paymentMethod === 'cash' ? 'نقداً' :
                     inv.paymentMethod === 'card' ? 'بطاقة' :
                     inv.paymentMethod === 'transfer' ? 'تحويل' : '-'}
                  </td>
                  <td className="p-3 text-xs">{whName(inv.warehouseId || 'main')}</td>
                  <td className="p-3 text-xs">{formatDate(inv.timestamp)}</td>
                  <td className="p-3">
                    <button
                      onClick={() => { if (requirePerm(appUser, 'printInvoice')) setInvoiceData(inv); }}
                      className="bg-teal-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-teal-700"
                    >
                      فتح
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">مفيش فواتير مطابقة</td>
                </tr>
              )}
            </tbody>
          </table>
          {hasMore && (
            <div className="flex justify-center p-4">
              <button
                onClick={() => loadInvoices(true)}
                disabled={loading}
                className="bg-teal-600 text-white px-6 py-2 rounded-lg font-bold hover:bg-teal-700 disabled:opacity-50"
              >
                {loading ? 'جاري التحميل...' : 'تحميل المزيد'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 🆕 مودال تسجيل دفعة إضافية على فاتورة دفعت جزئيًا */}
      {payingInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 w-full max-w-sm shadow-2xl space-y-4">
            <h3 className="font-black text-lg text-slate-800 dark:text-white">
              تسجيل دفعة - فاتورة #{payingInvoice.invoiceNumber}
            </h3>
            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-4 text-sm space-y-1">
              <p className="flex justify-between"><span className="text-slate-500">الإجمالي</span><span className="font-bold">{txAmount(payingInvoice).toLocaleString('en-US')} ج</span></p>
              <p className="flex justify-between"><span className="text-slate-500">مدفوع حتى الآن</span><span className="font-bold text-emerald-600">{(payingInvoice.totalPaid || 0).toLocaleString('en-US')} ج</span></p>
              <p className="flex justify-between"><span className="text-slate-500">المتبقي</span><span className="font-bold text-amber-600">{(payingInvoice.remaining || 0).toLocaleString('en-US')} ج</span></p>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">المبلغ المدفوع دلوقتي</label>
              <input
                type="number"
                min="0"
                max={payingInvoice.remaining}
                autoFocus
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold text-center outline-none focus:border-teal-500 bg-slate-50 dark:bg-slate-900"
                value={payAmount}
                onChange={e => setPayAmount(e.target.value)}
              />
            </div>
            <div className="flex gap-3">
              <button onClick={() => { setPayingInvoice(null); setPayAmount(''); }} className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600">
                إلغاء
              </button>
              <button onClick={handleAddInvoicePayment} className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-teal-700">
                حفظ الدفعة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
