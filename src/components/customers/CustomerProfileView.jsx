import React, { useState, useEffect, useMemo } from 'react';
import {
  collection, getDocs, doc, updateDoc, query, where, serverTimestamp, orderBy, increment, limit, runTransaction, arrayUnion, getAggregateFromServer, sum, count
} from 'firebase/firestore';
import { discountCheck, requirePerm } from '../../utils/permissions';
import { txAmount, computeInvoiceTotals } from '../../utils/money';
import {
  Users,
  Search,
  Edit,
  Trash2,
  Printer,
  MapPin,
  Phone,
  Wrench,
  X,
  Eye,
  HardHat,
  Headphones,
  MessageSquare,
  Award,
  MessageCircle
} from 'lucide-react';
import { AdvancedCharts } from '../common/AdvancedCharts';
import { TicketCard } from '../tickets/TicketCard';
import { TICKET_STATUSES } from '../../constants/tickets';
import { db } from '../../firebase/config';
import { getInventoryBySerial } from '../../utils/inventorySearch';
import { recordAudit } from '../../utils/audit';
import { tagManager } from '../../utils/TagManager';
import { showConfirm, showError, showInfo, showSuccess } from '../../utils/alerts';
import { isValidSaleQty, readNextInvoiceNumber } from '../../utils/invoiceNumber';
import { sendWhatsApp } from '../../utils/communications';
import { formatDate } from '../../utils/format';
import { phoneVariants } from '../../utils/search';
import { CustomerNewInvoiceTab } from './CustomerNewInvoiceTab';
import { CustomerInfoTab } from './CustomerInfoTab';

/** @param {Record<string, any>} props */
export function CustomerProfileView({ customer, onClose, systemSettings, setGlobalLoading, appUser, onCheckoutSuccess, technicians = [], maintenanceCenters = [], callCenters = [] }) {
  const [activeTab, setActiveTab] = useState('info'); 
  const [history, setHistory] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [stats, setStats] = useState(/** @type {Record<string, any>} */ ({ 
    totalSpent: 0, 
    avgTicket: 0, 
    lastVisit: null, 
    totalTickets: 0,
    totalReturns: 0,
    favoriteProducts: []
  }));
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [editedData, setEditedData] = useState(customer);
  const [, setAvailableTags] = useState([]);

  // 🛠️ FIX: خانة "الحالة" في كروت التذاكر هنا كانت متعطّلة تمامًا
  // (onStatusChange={() => {}})، فلما المستخدم يختار حالة جديدة، القيمة
  // كانت بترجع للقديمة فورًا مع أول إعادة رسم لأنها لسه مربوطة بـ
  // ticket.status الأصلي اللي معملهوش تحديث — وده كان بيبان للمستخدم
  // وكأن الـ dropdown "بيقفل بسرعة" قبل ما يلحق يختار. دلوقتي بنحدّث فعليًا
  // في Firestore وفي الحالة المحلية للتذاكر بعد نجاح التحديث.
  const handleTicketStatusChange = async (ticketId, newStatus) => {
    if (!requirePerm(appUser, 'changeTicketStatus')) return;
    try {
      await updateDoc(doc(db, 'tickets', ticketId), {
        status: newStatus,
        updatedAt: serverTimestamp(),
        // 🛠️ FIX: كان مش بيتسجل في statusHistory، فوقت الصيانة والـ SLA كانوا بيتحسبوا غلط
        statusHistory: arrayUnion({ status: newStatus, timestamp: new Date().toISOString(), by: appUser?.name || '-' }),
        history: arrayUnion({
          action: `تغيير الحالة إلى ${TICKET_STATUSES.find(s => s.value === newStatus)?.label || newStatus}`,
          timestamp: new Date().toISOString(),
          by: appUser?.name || '-'
        })
      });
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, status: newStatus } : t));
      showSuccess('تم تحديث حالة التذكرة');
    } catch (e) {
      showError('فشل تحديث الحالة: ' + e.message);
    }
  };

  // 🛠️ FIX: أزرار "عرض" و"تعديل" في كارت التذكرة هنا كانت onView={() => {}}
  // (مش بتعمل حاجة) و onEdit={(t)=>setEditingTicket(t)} كانت بتستدعي state
  // مش موجود أصلًا في المكوّن ده (setEditingTicket معرّف في مكوّن تاني
  // تمامًا هو EnhancedTicketManager)، يعني كانت بترمي خطأ لو حد ضغط عليها.
  // دلوقتي فيهم modal حقيقي للعرض والتعديل من نفس صفحة العميل.
  const [viewingCustomerTicket, setViewingCustomerTicket] = useState(null);
  const [editingCustomerTicket, setEditingCustomerTicket] = useState(null);
  const [editCustomerTicketData, setEditCustomerTicketData] = useState(/** @type {Record<string, any>} */ ({}));

  const openEditCustomerTicket = (ticket) => {
    setEditingCustomerTicket(ticket);
    setEditCustomerTicketData({
      status: ticket.status || 'created',
      priority: ticket.priority || 'medium',
      warrantyStatus: ticket.warrantyStatus || '',
      assignedTechnician: ticket.assignedTechnician || '',
      notes: ticket.notes || ''
    });
  };

  const handleSaveCustomerTicketEdit = async () => {
    if (!editingCustomerTicket) return;
    setGlobalLoading(true);
    try {
      const ticketRef = doc(db, 'tickets', editingCustomerTicket.id);
      const changedFields = [];
      if (editCustomerTicketData.status !== editingCustomerTicket.status) {
        changedFields.push(`الحالة: "${TICKET_STATUSES.find(s => s.value === editingCustomerTicket.status)?.label || editingCustomerTicket.status}" ← "${TICKET_STATUSES.find(s => s.value === editCustomerTicketData.status)?.label || editCustomerTicketData.status}"`);
      }
      if (editCustomerTicketData.priority !== editingCustomerTicket.priority) {
        changedFields.push(`الأولوية: "${editingCustomerTicket.priority || '-'}" ← "${editCustomerTicketData.priority}"`);
      }
      if (editCustomerTicketData.warrantyStatus !== (editingCustomerTicket.warrantyStatus || '')) {
        changedFields.push(`حالة الضمان: "${editingCustomerTicket.warrantyStatus || '-'}" ← "${editCustomerTicketData.warrantyStatus || '-'}"`);
      }
      if (editCustomerTicketData.assignedTechnician !== (editingCustomerTicket.assignedTechnician || '')) {
        changedFields.push(`الفني المسؤول: "${editingCustomerTicket.assignedTechnician || '-'}" ← "${editCustomerTicketData.assignedTechnician || '-'}"`);
      }
      if (editCustomerTicketData.notes !== (editingCustomerTicket.notes || '')) {
        changedFields.push(`الملاحظات اتعدّلت`);
      }

      const updatePayload = {
        status: editCustomerTicketData.status,
        priority: editCustomerTicketData.priority,
        warrantyStatus: editCustomerTicketData.warrantyStatus,
        assignedTechnician: editCustomerTicketData.assignedTechnician,
        notes: editCustomerTicketData.notes,
        updatedAt: serverTimestamp()
      };
      if (changedFields.length > 0) {
        updatePayload.history = arrayUnion({
          action: 'تعديل بيانات التذكرة (من صفحة العميل)',
          timestamp: new Date().toISOString(),
          by: appUser?.name || '-',
          details: changedFields.join(' | ')
        });
      }

      await updateDoc(ticketRef, updatePayload);
      setTickets(prev => prev.map(t => t.id === editingCustomerTicket.id ? { ...t, ...updatePayload } : t));
      showSuccess('تم تحديث التذكرة');
      setEditingCustomerTicket(null);
    } catch (e) {
      showError('فشل تحديث التذكرة: ' + e.message);
    }
    setGlobalLoading(false);
  };

  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState('');
  const [invoice, setInvoice] = useState(/** @type {Record<string, any>} */ ({ 
    discount: 0, 
    discountType: 'value', 
    taxEnabled: true, 
    installationFeeId: '', 
    technicianName: '',
    paymentMethod: 'cash',
    notes: ''
  }));

  useEffect(() => {
    const loadTags = async () => {
      await tagManager.loadTags();
      const tags = tagManager.getTagsByCategory('customer');
      setAvailableTags(tags.map(t => t.name));
    };
    loadTags();
  }, []);

  useEffect(() => {
     if (activeTab === 'history' || activeTab === 'info') {
        const fetchData = async () => {
            setGlobalLoading(true);
            try {
                const q = query(
                  collection(db, 'transactions'),
                  // 🛠️ الفواتير اللي اتسجل رقمها بصيغة تانية (+20…) مكانتش بتظهر في ملف العميل
                  where('phone', 'in', phoneVariants(customer.phone)),
                  where('type', '==', 'sell'),
                  orderBy('timestamp', 'desc'),
                  limit(100)
                );
                const snap = await getDocs(q);
                const transactions = snap.docs.map(d => ({id: d.id, ...d.data()}));
                setHistory(transactions);
                
                const tq = query(
                  collection(db, 'tickets'),
                  where('customerPhone', 'in', phoneVariants(customer.phone)),
                  orderBy("createdAt", "desc"),
                  limit(50)
                );
                const tSnap = await getDocs(tq);
                const ticketsData = tSnap.docs.map(d => ({id: d.id, ...d.data()}));
                setTickets(ticketsData);
                
                // 🛠️ إجمالي مشتريات العميل كان من آخر 100 فاتورة بس — دلوقتي من السيرفر على كل فواتيره
                let total = transactions.reduce((sum, t) => sum + txAmount(t), 0);
                let invCount = transactions.length;
                try {
                  const agg = (await getAggregateFromServer(query(
                    collection(db, 'transactions'),
                    where('phone', 'in', phoneVariants(customer.phone)),
                    where('type', '==', 'sell')
                  ), { total: sum('finalTotal'), n: count() })).data();
                  if (Number(agg.n) >= invCount) { total = Number(agg.total) || 0; invCount = Number(agg.n) || 0; }
                } catch (aggErr) { console.warn('customer total aggregate', aggErr); }
                const returns = transactions.filter(t => t.type === 'return').length;
                
                const productCount = {};
                transactions.forEach(t => {
                  if (t.type === 'sell') {
                    productCount[t.itemName] = (productCount[t.itemName] || 0) + 1;
                  }
                });
                
                const favoriteProducts = Object.entries(productCount)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5)
                  .map(([name, count]) => ({ name, count }));

                setStats({
                  totalSpent: total,
                  avgTicket: invCount > 0 ? total / invCount : 0,
                  lastVisit: transactions[0]?.timestamp,
                  totalTickets: ticketsData.length,
                  totalReturns: returns,
                  favoriteProducts
                });
                
            } catch(e) {
                console.error(e);
                if (e.code === 'permission-denied') {
                  showError("خطأ في الصلاحيات: تأكد من إعدادات قواعد الأمان في Firebase");
                } else {
                  showError("فشل جلب السجل: " + e.message);
                }
            }
            setGlobalLoading(false);
        };
        fetchData();
     }
  }, [activeTab, customer.phone, setGlobalLoading]);

  const handleUpdateCustomer = async () => {
    setGlobalLoading(true);
    try {
      await updateDoc(doc(db, 'customers', customer.id), editedData);
      recordAudit({ coll: 'customers', docId: customer.id, label: `تعديل بيانات العميل ${customer.name || ''}`, before: customer, patch: editedData, user: appUser });
      showSuccess("تم تحديث بيانات العميل");
      setEditingCustomer(false);
    } catch (error) {
      console.error(error);
      showError("حصلت مشكلة في تحديث البيانات");
    }
    setGlobalLoading(false);
  };

  // 🛠️ نفس معادلة نقطة البيع بالظبط (الخدمات/الضمان/نسبة ضريبة 0%) — utils/money
  const calculations = useMemo(() => computeInvoiceTotals(cart, invoice, systemSettings || {}), [cart, invoice, systemSettings]);

  const handleSearchItem = async (e) => {

  e.preventDefault();

  if (!search.trim()) return;

  setGlobalLoading(true);

  try {
    // 🛠️ بكل صيغ السيريال (كان بيفوّت السيريالات اللي فيها حروف كبيرة أو متخزنة كرقم)
    const snap = await getInventoryBySerial(search, [['isDeleted', '==', false], ['quantity', '>', 0]]);

    if (!snap.empty) {

      const item = { id: snap.docs[0].id, ...snap.docs[0].data() };

      const existing = cart.find(i => i.id === item.id);

      if (existing) {
        setCart(cart.map(i =>
          i.id === item.id
            ? { ...i, quantity: (i.quantity || 1) + 1 }
            : i
        ));
      } else {
        setCart([...cart, { ...item, quantity: 1 }]);
      }

      setSearch('');

    } else {

      showError("الباركود غير صحيح أو الكمية غير متوفرة");

    }

  } catch (err) {

    console.error(err);
    showError("خطأ في البحث");

  }

  setGlobalLoading(false);

};

  const handleCheckout = async () => {
    if (!requirePerm(appUser, 'makeSale')) return;
      if (cart.length === 0) return showError("من فضلك ضيف منتج واحد على الأقل");
      if (calculations.finalTotal < 0) return showError("الإجمالي لا يمكن أن يكون سالباً");
      // 🛠️ حد الخصم المسموح للموظف كان بيتشيّك في الكاشير بس — من ملف العميل أي خصم كان بيعدّي
      const dc = discountCheck(appUser, calculations.subtotal, calculations.discountAmount);
      if (!dc.ok) return showError(`الخصم ${dc.pct}% أكبر من الحد المسموح لك (${dc.max}%). اعمل الفاتورة من الكاشير عشان موافقة المدير.`);

      const confirmed = await showConfirm(
        'تأكيد الفاتورة',
        `متأكد إنك عايز تطلع فاتورة بقيمة ${calculations.finalTotal} ج للعميل ${customer.name}؟`
      );
      
      if (!confirmed) return;

      setGlobalLoading(true);
      let invId = '';
      try {
         for (const ci of cart) {
           if (!isValidSaleQty(ci.quantity || 1)) throw new Error(`كمية غير صالحة للمنتج ${ci.name}`);
         }
         const transRef = doc(collection(db, 'transactions'));
         await runTransaction(db, async (t) => {
             const invoiceCounter = await readNextInvoiceNumber(t);
             invId = invoiceCounter.number;
             // 🛠️ نفس الصنف في سطرين كان بيتخصم مرة واحدة (كل سطر بيقرا نفس الرصيد)، والخدمات كانت بتتدوّر في المخزون
             const need = new Map();
             cart.filter((ci) => !ci.isService).forEach((ci) => {
               const cur = need.get(ci.id) || { name: ci.name, qty: 0 };
               cur.qty += Number(ci.quantity) || 1;
               need.set(ci.id, cur);
             });
             const ids = [...need.keys()];
             const itemSnaps = await Promise.all(ids.map((id) => t.get(doc(db, 'inventory', id))));
             ids.forEach((id, idx) => {
                 const snap = itemSnaps[idx];
                 const { name, qty } = need.get(id);
                 if (!snap.exists() || (Number(snap.data().quantity) || 0) < qty) throw new Error(`المنتج ${name} غير متوفر بالكمية المطلوبة!`);
             });
             ids.forEach((id, idx) => {
                 t.update(doc(db, 'inventory', id), { quantity: (Number(itemSnaps[idx].data().quantity) || 0) - need.get(id).qty, updatedAt: serverTimestamp() });
             });

             const joinedNames = cart.map(i => i.name).join(' + ');
             const joinedSerials = cart.map(i => i.serialNumber).join(', ');

             invoiceCounter.commit();
             t.set(transRef, {
                 ...calculations,
                 customerName: customer.name,
                 phone: customer.phone,
                 technicianName: invoice.technicianName,
                 discount: Number(invoice.discount) || 0,
                 discountType: invoice.discountType || 'value',
                 type: 'sell',
                 // 🛠️ FIX: الفواتير من ملف العميل كانت من غير warehouseId، فكانت بتختفي من
                 // تقارير/داشبورد/مالية الفرع (كلها بتفلتر بالمخزن) ومن إجماليات المخزن
                 warehouseId: appUser.assignedWarehouseId || 'main',
                 totalPaid: calculations.finalTotal,
                 remaining: 0,
                 paymentStatus: 'paid',
                 paymentHistory: [{ amount: calculations.finalTotal, method: invoice.paymentMethod || 'cash', date: new Date().toISOString(), by: appUser.name || appUser.email || '' }],
                 items: cart, 
                 itemName: joinedNames,
                 serialNumber: joinedSerials,
                 operator: appUser.name || appUser.email,
                 invoiceNumber: invId,
                 paymentMethod: invoice.paymentMethod,
                 notes: invoice.notes,
                 timestamp: serverTimestamp()
             });
             
             const customerRef = doc(db, 'customers', customer.id);
             t.update(customerRef, {
               totalPurchases: increment(1),
               lastPurchase: serverTimestamp()
             });
         });
         
         onCheckoutSuccess({
            id: transRef.id,
            customerName: customer.name,
            phone: customer.phone,
            ...invoice,
            ...calculations,
            items: cart,
            invoiceNumber: invId,
            date: new Date().toISOString(),
            operator: appUser.name || appUser.email
         });
         
         showSuccess("تم البيع وإصدار الفاتورة");
      } catch(e) {
         console.error(e);
         showError(e.message || "حصلت مشكلة في إتمام العملية");
      }
      setGlobalLoading(false);
  };

  const handleSendSMS = async () => {
    showInfo("سيتم تفعيل خدمة SMS قريباً");
  };

  const handleSendWhatsApp = () => {
    const message = `مرحباً ${customer.name}،\nنشكرك على تعاملك مع ${systemSettings.storeName}`;
    sendWhatsApp(customer.phone, message);
  };

  return (
      <div className="bg-white dark:bg-slate-800 rounded-[2rem] shadow-xl border border-slate-100 dark:border-slate-700 overflow-hidden text-right flex flex-col max-h-full" dir="rtl">
          <div className="p-6 border-b bg-teal-600 text-white">
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 bg-white/20 rounded-2xl flex items-center justify-center text-3xl font-black backdrop-blur-sm">
                  {customer.name?.charAt(0)}
                </div>
                <div>
                  <h2 className="text-2xl font-black mb-1">{customer.name}</h2>
                  <div className="flex items-center gap-3 text-sm opacity-90">
                    <span className="flex items-center gap-1"><Phone size={14}/> {customer.phone}</span>
                    {customer.email && <span>• {customer.email}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {(customer.tags || []).map(tag => (
                      <span key={tag} className="bg-white/20 px-2 py-0.5 rounded text-[11px] font-bold">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={handleSendWhatsApp}
                  className="p-2 bg-green-500/20 rounded-lg hover:bg-green-500/30 transition-colors"
                  title="إرسال واتساب"
                >
                  <MessageCircle size={18}/>
                </button>
                <button 
                  onClick={handleSendSMS}
                  className="p-2 bg-blue-500/20 rounded-lg hover:bg-blue-500/30 transition-colors"
                  title="إرسال SMS"
                >
                  <MessageSquare size={18}/>
                </button>
                <button 
                  onClick={() => setEditingCustomer(!editingCustomer)}
                  className="p-2 bg-white/20 rounded-lg hover:bg-white/30 transition-colors"
                  title="تعديل البيانات"
                >
                  <Edit size={18}/>
                </button>
                <button onClick={onClose} className="p-2 bg-white/20 rounded-lg hover:bg-white/30 transition-colors">
                  <X size={20}/>
                </button>
              </div>
            </div>
            
            <div className="flex flex-wrap gap-3 mt-4">
              {customer.productCategory && 
                <span className="bg-white/20 px-3 py-1.5 rounded-lg text-sm font-bold backdrop-blur-sm border border-white/30">
                  {customer.productCategory} {customer.productModel && `- ${customer.productModel}`}
                </span>
              }
              {customer.issue && 
                <span className="bg-rose-500/30 px-3 py-1.5 rounded-lg text-sm font-bold backdrop-blur-sm border border-white/30">
                  {customer.issue}
                </span>
              }
            </div>
          </div>

          <div className="flex border-b bg-white dark:bg-slate-800 overflow-x-auto">
              <button 
                onClick={()=>setActiveTab('info')} 
                className={`px-6 py-4 font-black text-sm transition-colors whitespace-nowrap ${activeTab === 'info' ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-b-2 border-teal-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
              >
                المعلومات العامة
              </button>
              <button 
                onClick={()=>setActiveTab('new_invoice')} 
                className={`px-6 py-4 font-black text-sm transition-colors whitespace-nowrap ${activeTab === 'new_invoice' ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-b-2 border-teal-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
              >
                إصدار فاتورة
              </button>
              <button 
                onClick={()=>setActiveTab('history')} 
                className={`px-6 py-4 font-black text-sm transition-colors whitespace-nowrap ${activeTab === 'history' ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-b-2 border-teal-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
              >
                سجل المشتريات
              </button>
              <button 
                onClick={()=>setActiveTab('tickets')} 
                className={`px-6 py-4 font-black text-sm transition-colors whitespace-nowrap ${activeTab === 'tickets' ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-b-2 border-teal-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
              >
                تذاكر الصيانة
              </button>
              <button 
                onClick={()=>setActiveTab('analytics')} 
                className={`px-6 py-4 font-black text-sm transition-colors whitespace-nowrap ${activeTab === 'analytics' ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-b-2 border-teal-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
              >
                التحليلات
              </button>
          </div>

          {/* تبويب بيانات العميل */}
      <CustomerInfoTab ctx={{ activeTab, calculations, callCenters, cart, customer, editedData, editingCustomer, handleCheckout, handleSearchItem, handleTicketStatusChange, handleUpdateCustomer, history, invoice, maintenanceCenters, openEditCustomerTicket, search, setCart, setEditedData, setEditingCustomer, setInvoice, setSearch, setViewingCustomerTicket, stats, systemSettings, technicians, tickets }} />

      {/* 🆕 مودال عرض تفاصيل التذكرة من صفحة العميل */}
      {viewingCustomerTicket && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-4 border-b pb-3">
              <h3 className="font-black text-lg flex items-center gap-2">
                <Eye className="text-teal-600" size={20}/> تذكرة #{viewingCustomerTicket.ticketNumber}
              </h3>
              <button onClick={() => setViewingCustomerTicket(null)} className="text-slate-400 hover:text-rose-600"><X size={22}/></button>
            </div>
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">الحالة</p>
                  <p className="font-bold">{TICKET_STATUSES.find(s => s.value === viewingCustomerTicket.status)?.label || viewingCustomerTicket.status}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">الأولوية</p>
                  <p className="font-bold">{viewingCustomerTicket.priority === 'high' ? 'عالية' : viewingCustomerTicket.priority === 'medium' ? 'متوسطة' : 'منخفضة'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">الجهاز / الموديل</p>
                  <p className="font-bold">{viewingCustomerTicket.deviceModel || viewingCustomerTicket.device || '-'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">حالة الضمان</p>
                  <p className="font-bold">{viewingCustomerTicket.warrantyStatus || '-'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">الفني المسؤول</p>
                  <p className="font-bold">{viewingCustomerTicket.assignedTechnician || '-'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">تاريخ الإنشاء</p>
                  <p className="font-bold">{formatDate(viewingCustomerTicket.createdAt)}</p>
                </div>
              </div>
              {viewingCustomerTicket.issue && (
                <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                  <p className="text-xs text-slate-500 mb-1">وصف المشكلة</p>
                  <p className="font-bold">{viewingCustomerTicket.issue}</p>
                </div>
              )}
              {viewingCustomerTicket.notes && (
                <div className="bg-amber-50/50 dark:bg-amber-900/10 p-3 rounded-xl border border-amber-200 dark:border-amber-800">
                  <p className="text-xs text-amber-700 dark:text-amber-400 mb-1">ملاحظات</p>
                  <p className="font-bold">{viewingCustomerTicket.notes}</p>
                </div>
              )}
            </div>
            <button
              onClick={() => { setViewingCustomerTicket(null); openEditCustomerTicket(viewingCustomerTicket); }}
              className="w-full mt-4 bg-teal-600 text-white py-2.5 rounded-xl font-bold hover:bg-teal-700 flex items-center justify-center gap-2"
            >
              <Edit size={16}/> تعديل التذكرة
            </button>
          </div>
        </div>
      )}

      {/* 🆕 مودال تعديل سريع للتذكرة من صفحة العميل (بدون الحاجة للخروج
          للصفحة الرئيسية لإدارة التذاكر) */}
      {editingCustomerTicket && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-4 border-b pb-3">
              <h3 className="font-black text-lg flex items-center gap-2">
                <Edit className="text-emerald-600" size={20}/> تعديل تذكرة #{editingCustomerTicket.ticketNumber}
              </h3>
              <button onClick={() => setEditingCustomerTicket(null)} className="text-slate-400 hover:text-rose-600"><X size={22}/></button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">الحالة</label>
                  <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900" value={editCustomerTicketData.status} onChange={e => setEditCustomerTicketData({...editCustomerTicketData, status: e.target.value})}>
                    {TICKET_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">الأولوية</label>
                  <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900" value={editCustomerTicketData.priority} onChange={e => setEditCustomerTicketData({...editCustomerTicketData, priority: e.target.value})}>
                    <option value="low">منخفضة</option>
                    <option value="medium">متوسطة</option>
                    <option value="high">عالية</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">حالة الضمان</label>
                  <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900" value={editCustomerTicketData.warrantyStatus} onChange={e => setEditCustomerTicketData({...editCustomerTicketData, warrantyStatus: e.target.value})}>
                    <option value="">-- اختر --</option>
                    <option value="in_warranty">داخل الضمان</option>
                    <option value="out_of_warranty">خارج الضمان</option>
                    <option value="unidentified">غير معرف</option>
                    <option value="repair_invoice">فاتورة اصلاح</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">الفني المسؤول</label>
                  <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900" value={editCustomerTicketData.assignedTechnician} onChange={e => setEditCustomerTicketData({...editCustomerTicketData, assignedTechnician: e.target.value})}>
                    <option value="">-- غير محدد --</option>
                    {(systemSettings?.technicians || []).map((tech, idx) => <option key={idx} value={tech}>{tech}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">ملاحظات</label>
                <textarea rows={3} className="w-full border p-2.5 rounded-xl text-sm resize-none bg-white dark:bg-slate-900" value={editCustomerTicketData.notes} onChange={e => setEditCustomerTicketData({...editCustomerTicketData, notes: e.target.value})} />
              </div>
              <p className="text-xs text-slate-400">
                لتعديل بيانات أوسع (الجهاز، قطع الغيار، التكلفة...) استخدم صفحة "تذاكر الصيانة" الرئيسية.
              </p>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={handleSaveCustomerTicketEdit} className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl font-bold hover:bg-emerald-700">حفظ التعديلات</button>
              <button onClick={() => setEditingCustomerTicket(null)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-2.5 rounded-xl font-bold">إلغاء</button>
            </div>
          </div>
        </div>
      )}
      </div>
  );
}
// ==========================================================================
// 🎫 مكون عرض التذكرة في القائمة
// ==========================================================================
