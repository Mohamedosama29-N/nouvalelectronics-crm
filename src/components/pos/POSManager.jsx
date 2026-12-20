import React, { useState, useEffect, useMemo } from 'react';
import {
  onSnapshot, collection, addDoc, getDocs, getDocsFromCache, getDoc, doc, updateDoc, query, where, serverTimestamp, orderBy, increment, limit, runTransaction, writeBatch
} from 'firebase/firestore';
import { computeInvoiceTotals } from '../../utils/money';
import { HELD_INVOICE_LABELS, cancelHeldInvoice, holdInvoiceForParts, mustRequestParts } from '../../utils/partsRequest';
import { getPartsSourceName, getPartsSourceWarehouse } from '../../utils/branch';
import { getInventoryBySerial, searchInventory } from '../../utils/inventorySearch';
import {
  Receipt,
  Search,
  User,
  Phone,
  Loader2,
  X,
  Image as ImageIcon,
  UserPlus,
  Link2 as LinkIcon,
  CheckCircle,
  ScanLine
} from 'lucide-react';
import { InvoiceRenderer } from './InvoiceRenderer';
import { BarcodeScannerModal } from '../common/BarcodeScannerModal';
import { AnimatedNumber } from '../common/AnimatedNumber';
import { PosSuggestions } from '../ai/PosSuggestions';
import { ShiftBadge } from '../ai/ShiftBadge';
import { QrImage } from '../common/QrImage';
import { db } from '../../firebase/config';
import { discountCheck, requirePerm } from '../../utils/permissions';
import { useDebounce } from '../../hooks/useDebounce';
import { logUserActivity } from '../../utils/activityLog';
import { showConfirm, showError, showInfo, showSuccess } from '../../utils/alerts';
import { isValidSaleQty, readNextInvoiceNumber, sanitizeQty } from '../../utils/invoiceNumber';
import { buildQueryTokens, buildSearchTokens, normalizePhone, normalizeSearch } from '../../utils/search';
import { ymdLocal } from '../../utils/localDate';
import { DB_IS_TURSO, callServerFn } from '../../utils/serverSession';

// 📴 الكميات اللي اتباعت من غير نت على الجهاز ده (بتتصفّر أول ما النت يرجع والمبيعات تتزامن)
const OFFLINE_RESERVED_KEY = 'erp_offline_reserved';
function readOfflineReserved() {
  try { return JSON.parse(localStorage.getItem(OFFLINE_RESERVED_KEY) || '{}') || {}; } catch { return {}; }
}
function writeOfflineReserved(v) {
  try { localStorage.setItem(OFFLINE_RESERVED_KEY, JSON.stringify(v)); } catch { /* مفيش تخزين */ }
}
if (typeof window !== 'undefined') window.addEventListener('online', () => { try { localStorage.removeItem(OFFLINE_RESERVED_KEY); } catch { /* */ } });

export function POSManager({ appUser, systemSettings, setGlobalLoading, prefillFromTicket, onConsumeTicketPrefill }) { 
  const [sellQty, setSellQty] = useState(1);
  const [search, setSearch] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [foundItem, setFoundItem] = useState(null);
  const [invoice, setInvoice] = useState({ 
    customerName: '', 
    phone: '', 
    email: '',
    discount: 0, 
    discountType: 'value', 
    taxEnabled: true, 
    installationFeeId: '', 
    technicianName: '',
    paymentMethod: 'cash',
    notes: '',
    bankTransferDetails: '',
    cardLastFour: '',
    // ✨ ميزة جديدة: ربط الفاتورة بتذكرة الصيانة اللي طلعت منها (لو موجودة)
    ticketId: '',
    ticketNumber: ''
  });
  const [invoiceData, setInvoiceData] = useState(null);
  // 🆕 دفعة جزئية (تقسيط) - افتراضيًا الفاتورة بتتدفع بالكامل زي ما كان،
  // لكن تقدر تفعّل الخيار ده لو العميل هيدفع جزء بس دلوقتي
  const [isPartialPayment, setIsPartialPayment] = useState(false);
  // 💳 تقسيم الدفع على أكتر من طريقة (كاش + فيزا + إنستاباي + محفظة)
  const [split, setSplit] = useState({ cash: '', card: '', instapay: '', wallet: '' });
  const splitTotal = ['cash', 'card', 'instapay', 'wallet'].reduce((a, k) => a + (Number(split[k]) || 0), 0);
  const [amountPaidNow, setAmountPaidNow] = useState('');
  const [recentCustomers, setRecentCustomers] = useState([]);
  const [, setSearchHistory] = useState([]);
  const [cart, setCart] = useState([]);
  // 📦 الفواتير المعلّقة على قطع الغيار (للموظف اللي مالوش مخزن)
  const [heldId, setHeldId] = useState(null);
  const [heldList, setHeldList] = useState([]);
  useEffect(() => {
    if (!appUser?.id || !mustRequestParts(appUser)) return undefined;
    const unsub = onSnapshot(query(collection(db, 'heldInvoices'), where('createdById', '==', appUser.id), orderBy('createdAt', 'desc'), limit(30)), (snap) => {
      setHeldList(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((h) => ['waiting_parts', 'ready', 'rejected'].includes(h.status)));
    }, () => {});
    return unsub;
  }, [appUser]);

  // ✨ ميزة جديدة: تعبئة نقطة البيع تلقائيًا لما الفاتورة جاية من تذكرة صيانة
  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!prefillFromTicket) return;
    setInvoice(prev => ({
      ...prev,
      customerName: prefillFromTicket.customerName || '',
      phone: prefillFromTicket.customerPhone || '',
      ticketId: prefillFromTicket.ticketId || '',
      ticketNumber: prefillFromTicket.ticketNumber || '',
      // 🧾 الضريبة زي ما اتحددت جوه التذكرة (وبنفس نسبتها) عشان الفاتورة = «الإجمالي للعميل»
      ...(prefillFromTicket.taxEnabled !== undefined ? { taxEnabled: !!prefillFromTicket.taxEnabled } : {}),
      ...(prefillFromTicket.taxEnabled && prefillFromTicket.taxRate !== undefined && prefillFromTicket.taxRate !== null ? { taxRate: Number(prefillFromTicket.taxRate) } : {})
    }));

    // 🛠️ FIX: كل قطع الغيار كانت بتتحول لـ"خدمات" عامة بدون خصم من
    // المخزون، حتى لو كانت فعليًا قطعة حقيقية مرتبطة بصنف في المخزون.
    // دلوقتي: لو القطعة معاها id حقيقي، بنتحقق من وجودها وكميتها المتاحة
    // فعليًا دلوقتي (مش الكمية القديمة المحفوظة وقت إضافتها للتذكرة، اللي
    // ممكن تكون اتغيرت)، وبتتحط في السلة كصنف حقيقي يتخصم من المخزون عند
    // الدفع. لو القطعة اتضافت يدويًا بدون ربط بالمخزون (أو الصنف بقى مش
    // موجود/اتحذف)، بتفضل تتعامل كخدمة عادية زي قبل كده.
    const loadPrefillItems = async () => {
      const rawItems = prefillFromTicket.items || [];
      const cartItems = [];

      for (let idx = 0; idx < rawItems.length; idx++) {
        const item = rawItems[idx];
        // 🛠️ القطع اللي اتخصمت على التذكرة كانت بتدخل السلة كـ"خدمة": فمكانش جنبها اختيار «ضمان»،
        // ومكانتش بتتخصم ولا بيتعمل لها ضمان. دلوقتي قطعة عادية بس من غير خصم مخزون تاني (noStock).
        const fallbackServiceItem = {
          id: `ticket-item-${prefillFromTicket.ticketId}-${idx}`,
          inventoryId: item.id || null,
          name: item.name,
          price: Number(item.price) || 0,
          quantity: Number(item.quantity) || 1,
          serialNumber: item.serialNumber || '-',
          ...(item.warrantyMonths !== undefined ? { warrantyMonths: item.warrantyMonths } : {}),
          ...(item.cost !== undefined ? { cost: item.cost } : {}),
          isService: false,
          noStock: true,
          fromTicket: true,
          underWarranty: false
        };

        // 🔗 القطعة اتخصمت من المخزن وقت ما اتضافت على التذكرة: هنا سعر بس من غير خصم تاني
        if (!item.id || item.stockDeducted) {
          cartItems.push(fallbackServiceItem);
          continue;
        }

        try {
          const snap = await getDoc(doc(db, 'inventory', item.id));
          if (!snap.exists() || snap.data().isDeleted) {
            cartItems.push(fallbackServiceItem);
            continue;
          }
          const invData = snap.data();
          const availableQty = Number(invData.quantity) || 0;
          const requestedQty = Number(item.quantity) || 1;

          if (availableQty <= 0) {
            showError(`⚠️ "${item.name}" نفذ من المخزون - اتضافت كخدمة بدون خصم مخزون`);
            cartItems.push(fallbackServiceItem);
            continue;
          }

          const finalQty = Math.min(requestedQty, availableQty);
          if (finalQty < requestedQty) {
            showError(`⚠️ الكمية المتاحة من "${item.name}" أقل من المطلوب (متاح ${availableQty} فقط)`);
          }

          cartItems.push({
            id: item.id,
            name: invData.name,
            price: Number(invData.price) || 0,
            quantity: finalQty,
            stockAtAdd: availableQty,
            serialNumber: invData.serialNumber || item.serialNumber || '-',
            fromTicket: true,
            isService: false,
            underWarranty: false
          });
        } catch (error) {
          console.error('Failed to verify ticket spare part stock:', error);
          cartItems.push(fallbackServiceItem);
        }
      }

      // 🧾 فك وتركيب / رسوم التذكرة بتنزل في الفاتورة كخدمات (عليها ضريبة لو اتحدد كده في التذكرة)
      (Array.isArray(prefillFromTicket.fees) ? prefillFromTicket.fees : []).forEach((f, i) => {
        const amount = Number(f?.amount) || 0;
        if (amount <= 0) return;
        cartItems.push({
          id: `ticket-fee-${prefillFromTicket.ticketId}-${i}`,
          name: f.label || 'فك وتركيب',
          price: amount,
          quantity: 1,
          serialNumber: '-',
          isService: true,
          taxable: !!(prefillFromTicket.taxEnabled && prefillFromTicket.taxOnFees),
          fromTicket: true,
          underWarranty: false
        });
      });

      if (cartItems.length > 0) {
        setCart(prev => [...prev, ...cartItems]);
      }
      showInfo(`تم تجهيز بيانات التذكرة #${prefillFromTicket.ticketNumber} في الفاتورة`);
    };

    loadPrefillItems();
    if (onConsumeTicketPrefill) onConsumeTicketPrefill();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillFromTicket]);

  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', email: '' });
  const [paymentModal, setPaymentModal] = useState(false);
  const [cashReceived, setCashReceived] = useState(0);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrcode, setQrcode] = useState('');
  // ✨ ميزة جديدة: بحث ذكي عن العميل أثناء الكتابة في اسم العميل
  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const debouncedCustomerName = useDebounce(invoice.customerName, 400);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    const term = (debouncedCustomerName || '').trim();
    if (term.length < 2) {
      setCustomerSuggestions([]);
      return;
    }
    const tokens = buildQueryTokens(term);
    if (tokens.length === 0) return;

    let cancelled = false;
    const search = async () => {
      setSearchingCustomers(true);
      try {
        const q = query(
          collection(db, 'customers'),
          where('searchTokens', 'array-contains-any', tokens),
          limit(20)
        );
        const snap = await getDocs(q);
        let results = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        // ترتيب النتائج: الأقرب لبداية الاسم أولاً
        const normalizedTerm = normalizeSearch(term);
        results.sort((a, b) => {
          const aStarts = normalizeSearch(a.name || '').startsWith(normalizedTerm) ? 0 : 1;
          const bStarts = normalizeSearch(b.name || '').startsWith(normalizedTerm) ? 0 : 1;
          return aStarts - bStarts;
        });
        if (!cancelled) setCustomerSuggestions(results.slice(0, 6));
      } catch (error) {
        console.error("Customer search error:", error);
      }
      if (!cancelled) setSearchingCustomers(false);
    };
    search();
    return () => { cancelled = true; };
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [debouncedCustomerName]);

  useEffect(() => {
    const fetchRecentCustomers = async () => {
      try {
        const q = query(collection(db, 'customers'), orderBy('lastPurchase', 'desc'), limit(5));
        const snap = await getDocs(q);
        setRecentCustomers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (error) {
        console.error("Error fetching recent customers:", error);
      }
    };
    fetchRecentCustomers();
  }, []);

  // ==========================================================================
  // 📊 حساب الإجمالي مع مراعاة الضمان والخدمات
  // ==========================================================================
  // 🛠️ المعادلة بقت في utils/money.computeInvoiceTotals (نفسها في البيع من ملف العميل)
  const calculations = useMemo(() => {
    if (cart.length === 0 && !foundItem) return { subtotal: 0, discountAmount: 0, taxAmount: 0, finalTotal: 0, installAmount: 0, servicesAmount: 0 };
    const lines = foundItem ? [{ ...foundItem, underWarranty: false, quantity: 1 }] : cart;
    return computeInvoiceTotals(lines, invoice, systemSettings || {});
  }, [foundItem, cart, invoice, systemSettings]);

  // ==========================================================================
  // 🔍 البحث عن المنتج وإضافته للسلة مع دعم الضمان
  // ==========================================================================
  // 📴 نسخة من مخزون فرعك على الجهاز للبيع من غير نت (بتتحدّث كل ما نقطة البيع تتفتح والنت شغال)
  const posWarehouse = mustRequestParts(appUser) ? getPartsSourceWarehouse() : (appUser?.assignedWarehouseId || 'main');
  const offlineStockQuery = useMemo(() => query(collection(db, 'inventory'), where('warehouseId', '==', posWarehouse), where('isDeleted', '==', false)), [posWarehouse]);
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const t = setTimeout(() => { getDocs(offlineStockQuery).catch(() => {}); }, 1500);
    return () => clearTimeout(t);
  }, [offlineStockQuery]);
  const offlineStockLookup = async (term) => {
    let cached;
    try { cached = await getDocsFromCache(offlineStockQuery); } catch { return null; }
    const v = String(term).trim().toLowerCase();
    const docs = cached.docs.filter((d) => String(d.data().serialNumber ?? '').trim().toLowerCase() === v && (Number(d.data().quantity) || 0) > 0);
    return { docs, empty: docs.length === 0 };
  };

  const handleSearch = async (e, overrideTerm) => {
    e?.preventDefault?.();
    const rawTerm = typeof overrideTerm === 'string' ? overrideTerm : search;
    if (!rawTerm.trim()) return;

    setSearchHistory(prev => [rawTerm, ...prev.slice(0, 4)]);
    setGlobalLoading(true);

    try {
      // 🛠️ FIX (اتكشف في الاختبار الشامل): البحث كان بيحوّل الكود لحروف صغيرة ويدوّر عليه بمطابقة تامة،
      // فأي سيريال فيه حروف كبيرة (AC-77، 4403A…) كان بيطلع «الباركود غير صحيح» رغم إنه موجود.
      // دلوقتي بندوّر بالكود زي ما اتكتب + صغير + كبير ونجمّع النتايج.
      const typed = rawTerm.trim();
      let snap;
      try {
        snap = await getInventoryBySerial(typed, [['isDeleted', '==', false], ['quantity', '>', 0]]);
      } catch (netErr) {
        // 📴 من غير نت: البحث كان بيفشل على طول («مشكلة في الاتصال»). دلوقتي بندوّر في نسخة مخزن الفرع
        // المحفوظة على الجهاز (بتتحمّل أول ما نقطة البيع تتفتح والنت شغال)، والبيع بيتحفظ ويتبعت لما النت يرجع.
        if (netErr?.code !== 'unavailable') throw netErr;
        const local = await offlineStockLookup(typed);
        if (!local) throw netErr;
        snap = local;
        showInfo('📴 من غير نت: الصنف من نسخة المخزن المحفوظة على الجهاز — الكمية ممكن تكون اتغيّرت');
      }

      // 🛠️ الصنف بنختاره من مخزن البائع بس (كان بياخد أول نتيجة من أي فرع، فممكن البيع
      // يخصم من مخزن فرع تاني وهو مسجّل على فرع البائع)
      // 📦 الموظف اللي «مالوش مخزن»: الصنف بيتطلب من المخزن الرئيسي (مش بيتسحب مباشرة)
      const requestOnly = mustRequestParts(appUser);
      const myWarehouse = requestOnly ? getPartsSourceWarehouse() : (appUser?.assignedWarehouseId || 'main');
      const ownDoc = snap.docs.find(d => d.data().warehouseId === myWarehouse);
      if (!snap.empty && !ownDoc) {
        showError(requestOnly ? `❌ الصنف ده مش متوفر في ${getPartsSourceName()}` : "❌ الصنف ده مش متوفر في مخزنك (موجود في مخزن تاني)");
        setGlobalLoading(false);
        return;
      }

      if (ownDoc) {
        const item = { 
          id: ownDoc.id, 
          ...ownDoc.data(),
          underWarranty: false, // ✅ إضافة خاصية الضمان
          isService: false      // ✅ إضافة خاصية الخدمة
        };
        
        const qtyRequested = sanitizeQty(sellQty);
        const availableQty = Number(item.quantity) || 0;

        const showQty = !requestOnly || appUser?.permissions?.viewSourceStock === true;
        if (qtyRequested > availableQty) {
          showError(showQty ? `❌ الكمية المطلوبة (${qtyRequested}) أكبر من المتاح (${availableQty})` : `❌ الكمية المطلوبة مش متاحة في ${getPartsSourceName()}`);
          setGlobalLoading(false);
          return;
        }
        if (requestOnly && !cart.some(i => i.id === item.id)) {
          showInfo(`📦 مالكش مخزن: القطعة دي هتتطلب من ${getPartsSourceName()}، والفاتورة هتتعلّق لحد ما يوافق.`);
        }

        const existingIndex = cart.findIndex(i => i.id === item.id);

        if (existingIndex !== -1) {
          // ✅ تحديث الكمية مع الحفاظ على حالة الضمان
          const newQty = cart[existingIndex].quantity + qtyRequested;
          if (newQty > availableQty) {
            showError(showQty ? `❌ تم تجاوز الحد المتاح في المخزن (${availableQty})` : `❌ الكمية دي مش متاحة في ${getPartsSourceName()}`);
            setGlobalLoading(false);
            return;
          }
          const updatedCart = [...cart];
          updatedCart[existingIndex] = { 
            ...updatedCart[existingIndex], 
            quantity: newQty
          };
          setCart(updatedCart);
        } else {
          // ✅ إضافة منتج جديد مع underWarranty = false
          setCart([...cart, { 
            ...item, 
            quantity: qtyRequested,
            stockAtAdd: availableQty,
            underWarranty: false,
            isService: false
          }]);
        }

        setSellQty(1);
        setSearch('');
        setFoundItem(null);
      } else {
        // 🆕 مفيش كود مطابق بالظبط → ندوّر بالاسم/جزء من الكود في مخزنك بدل رسالة «غير صحيح» على طول
        let hits = [];
        try { hits = (await searchInventory(typed, { warehouseId: myWarehouse, max: 8 })).items.filter((x) => (Number(x.quantity) || 0) > 0); } catch { /* */ }
        if (hits.length === 1 && hits[0].serialNumber && String(hits[0].serialNumber) !== typed && !overrideTerm) {
          setGlobalLoading(false);
          return handleSearch(null, String(hits[0].serialNumber));
        }
        if (hits.length > 1) {
          showError(`مفيش كود «${typed}» بالظبط. أقرب أصناف في مخزنك:\n${hits.map((x) => `• ${x.name} — ${x.serialNumber}`).join('\n')}\nاكتب الكود كامل.`);
        } else {
          showError("❌ الباركود غير صحيح أو الكمية غير متوفرة");
        }
        setFoundItem(null);
      }
    } catch (err) {
      console.error(err);
      if (err.code === 'permission-denied') {
        showError("خطأ في الصلاحيات: تأكد من إعدادات قواعد الأمان في Firebase");
      } else {
        showError("خطأ في البحث: " + err.message);
      }
    }
    setGlobalLoading(false);
  };

  // ==========================================================================
  // 👤 اختيار عميل
  // ==========================================================================
  const handleSelectCustomer = (customer) => {
    setInvoice({
      ...invoice,
      customerName: customer.name,
      phone: customer.phone,
      email: customer.email || ''
    });
    setShowCustomerModal(false);
  };

  // ==========================================================================
  // ➕ إضافة عميل جديد
  // ==========================================================================
  const handleAddNewCustomer = async () => {
    if (!newCustomer.name || !newCustomer.phone) {
      showError("الاسم ورقم الهاتف مطلوبان");
      return;
    }

    setGlobalLoading(true);
    try {
      await addDoc(collection(db, 'customers'), {
        ...newCustomer,
        createdAt: serverTimestamp(),
        createdBy: appUser.id,
        createdByName: appUser.name,
        searchKey: normalizeSearch(`${newCustomer.name} ${newCustomer.phone} ${newCustomer.email || ''}`)
      });
      
      setInvoice({
        ...invoice,
        customerName: newCustomer.name,
        phone: newCustomer.phone,
        email: newCustomer.email
      });
      
      setShowCustomerModal(false);
      setNewCustomer({ name: '', phone: '', email: '' });
      showSuccess("تم إضافة العميل بنجاح");
      
    } catch (error) {
      console.error(error);
      showError("حدث خطأ أثناء إضافة العميل");
    }
    setGlobalLoading(false);
  };

  // ==========================================================================
  // 🗑️ إزالة من السلة
  // ==========================================================================
  // 🛠️ كان بيشيل كل السطور اللي ليها نفس السيريال — وكل قطع التذكرة سيريالها "-"،
  // فحذف قطعة واحدة كان بيمسح الباقي معاها. دلوقتي بيشيل السطر ده بس.
  const handleRemoveFromCart = (item) => {
    setCart(cart.filter(i => i !== item));
  };

  // ==========================================================================
  // 🧹 تفريغ السلة
  // ==========================================================================
  const handleClearCart = () => {
    setCart([]);
    setFoundItem(null);
  };

  // ==========================================================================
  // 💳 معالجة الدفع
  // ==========================================================================
  const handleProcessPayment = () => {
    if (!requirePerm(appUser, 'makeSale')) return;
    if (cart.length === 0 && !foundItem) {
      showError("السلة فارغة");
      return;
    }
    if (!invoice.customerName) {
      showError("يرجى اختيار عميل");
      return;
    }
    setPaymentModal(true);
  };

  // ==========================================================================
  // 📱 إنشاء QR Code
  // ==========================================================================
  const handleGenerateQR = () => {
    const qrData = {
      invoiceNumber: 'INV-' + Date.now().toString().slice(-8),
      total: calculations.finalTotal,
      customer: invoice.customerName,
      date: new Date().toISOString()
    };
    setQrcode(JSON.stringify(qrData));
    setShowQrModal(true);
  };

  // ==========================================================================
  // ✅ إتمام عملية البيع
  // ==========================================================================
  // ==========================================================================
// 💳 إتمام عملية البيع - باستخدام Batch (بديل)
// ==========================================================================
  // ▶️ تكملة فاتورة معلّقة: القطع اتصرفت بالفعل من المخزن الرئيسي (noStock) فمش هتتخصم تاني
  const resumeHeld = async (h) => {
    if (cart.length && !(await showConfirm('تكملة فاتورة معلّقة', 'السلة فيها أصناف — هتتشال ونحط الفاتورة المعلّقة مكانها. موافق؟'))) return;
    setCart((h.cart || []).map((l) => ({ ...l })));
    setInvoice((prev) => ({ ...prev, ...(h.invoice || {}) }));
    setHeldId(h.id);
    showInfo('الفاتورة المعلّقة اتحمّلت — راجعها ودوس إتمام البيع');
  };
  const cancelHeld = async (h) => {
    const ok = await showConfirm('إلغاء الفاتورة المعلّقة', h.status === 'waiting_parts'
      ? 'الفاتورة هتتلغي، وطلب القطع اللي لسه مستني في التحويلات هيتلغي معاها تلقائي. متابعة؟'
      : h.status === 'ready' ? 'الفاتورة هتتلغي، والقطع اللي اتصرفت لها هترجع لمخزنها. متابعة؟' : 'الفاتورة المعلّقة هتتلغي. متابعة؟');
    if (!ok) return;
    try {
      const r = await cancelHeldInvoice(h, appUser);
      showSuccess(`الفاتورة المعلّقة اتلغت${r.returned ? ` ورجعت ${r.returned} قطعة للمخزن` : ''}${r.cancelled ? ` واتلغى ${r.cancelled} طلب قطع` : ''}`);
      if (heldId === h.id) { setHeldId(null); setCart([]); }
    } catch (e) { showError(e.message); }
  };

const handleCheckout = async () => {
    if (!requirePerm(appUser, 'makeSale')) return;
  if (cart.length === 0 && !foundItem) return showError("السلة فارغة");
  if (!invoice.customerName) return showError("يرجى إدخال اسم العميل");
  if (calculations.finalTotal < 0) return showError("الإجمالي لا يمكن أن يكون سالباً");

  // 📦 الموظف «مالوش مخزن»: لو في السلة قطع لسه ما اتصرفتش من المخزن الرئيسي → الفاتورة بتتعلّق
  // وبيتعمل طلب تحويل بالقطع، ولما المخزن الرئيسي يوافق الفاتورة تبان «جاهزة للتكملة»
  if (mustRequestParts(appUser)) {
    const needParts = cart.filter((l) => !l.isService && !l.noStock);
    if (needParts.length) {
      const ok = await showConfirm(
        'الفاتورة هتتعلّق على قطع الغيار',
        `مالكش مخزن، فالقطع دي لازم تتطلب من ${getPartsSourceName()} الأول:\n${needParts.map((l) => `• ${l.name} × ${l.quantity}`).join('\n')}\n\nهنحفظ الفاتورة «معلّقة» ونبعت طلب التحويل. لما ${getPartsSourceName()} يوافق، هتلاقيها في «الفواتير المعلّقة» جاهزة للتكملة.`
      );
      if (!ok) return;
      setGlobalLoading(true);
      try {
        const { requestIds } = await holdInvoiceForParts({ user: appUser, cart, invoice, warehouseId: appUser.assignedWarehouseId || '' });
        showSuccess(`اتعلّقت الفاتورة واتبعت ${requestIds.length > 1 ? `${requestIds.length} طلبات` : 'طلب'} قطع غيار للمخزن الرئيسي`);
        setCart([]);
        setInvoice((prev) => ({ ...prev, customerName: '', phone: '', email: '', discount: 0, notes: '', ticketId: '', ticketNumber: '' }));
        setHeldId(null);
      } catch (e) {
        showError('مقدرناش نعلّق الفاتورة: ' + (e?.message || e));
      }
      setGlobalLoading(false);
      return;
    }
  }

  // 🆕 التحقق من صحة الدفعة الجزئية قبل إتمام البيع
  let totalPaidNow = calculations.finalTotal;
  if (isPartialPayment) {
    const paidValue = Number(amountPaidNow);
    if (!amountPaidNow || paidValue <= 0) {
      return showError("أدخل المبلغ المدفوع الآن");
    }
    if (paidValue >= calculations.finalTotal) {
      return showError("المبلغ المدفوع أكبر من أو يساوي الإجمالي - شيل خيار الدفعة الجزئية لو هتدفع بالكامل");
    }
    totalPaidNow = paidValue;
  }
  const remainingAmount = calculations.finalTotal - totalPaidNow;

  // 🔑 حد الخصم المسموح للموظف
  const dc = discountCheck(appUser, calculations.subtotal, calculations.discountAmount);
  let discountApproval = null;
  if (!dc.ok) {
    if (!DB_IS_TURSO) return showError(`الخصم ${dc.pct}% أكبر من الحد المسموح لك (${dc.max}%). اطلب موافقة المدير.`);
    // 🔑 موافقة المدير: يكتب إيميله والباسورد على نفس الجهاز (السيرفر بيتأكد)
    const Swal = (await import('sweetalert2')).default;
    const r = await Swal.fire({
      title: 'موافقة المدير على الخصم',
      html: `<p style="font-size:13px">الخصم ${dc.pct}% أكبر من حدك (${dc.max}%).</p>
        <input id="mgr-email" class="swal2-input" placeholder="إيميل المدير" dir="ltr">
        <input id="mgr-pass" type="password" class="swal2-input" placeholder="باسورد المدير" dir="ltr">
        <input id="mgr-otp" class="swal2-input" placeholder="كود التحقق (لو مفعّل)" dir="ltr" inputmode="numeric">`,
      showCancelButton: true, confirmButtonText: 'موافقة', cancelButtonText: 'إلغاء', focusConfirm: false,
      preConfirm: async () => {
        try {
          return await callServerFn('approveDiscount', { email: document.getElementById('mgr-email').value, password: document.getElementById('mgr-pass').value, otp: document.getElementById('mgr-otp').value, pct: dc.pct });
        } catch (e) { Swal.showValidationMessage(e.message); return false; }
      },
    });
    if (!r.isConfirmed || !r.value?.ok) return;
    discountApproval = r.value;
  }
  if (invoice.paymentMethod === 'split' && Math.abs(splitTotal - totalPaidNow) > 0.01) {
    return showError(`مجموع طرق الدفع (${splitTotal}) لازم يساوي المبلغ المدفوع (${totalPaidNow})`);
  }
  
  // 🛠️ الأصناف اللي اتضافت من استلام أمر شراء بتتعمل بسعر بيع صفر — كانت بتتباع ببلاش من غير ما حد ياخد باله
  const zeroPriced = (foundItem ? [foundItem] : cart).filter((i) => !i.isService && !i.underWarranty && !(Number(i.price) > 0));
  if (zeroPriced.length) {
    const goOn = await showConfirm('أصناف سعرها صفر', `الأصناف دي سعر بيعها صفر: ${zeroPriced.map((i) => i.name).join('، ')}. تكمّل البيع كده؟`);
    if (!goOn) return;
  }

  const confirmed = await showConfirm(
    'تأكيد البيع',
    `هل أنت متأكد من إتمام عملية البيع بقيمة ${calculations.finalTotal} ج؟`
  );
  
  if (!confirmed) return;
  
  setGlobalLoading(true);
  let invId = '';
  
  try {
    // 🛠️ FIX: كان بيستخدم Batch مع قراءة الكمية (getDoc) قبلها بشكل منفصل.
    // ده معناه لو كاشيرين بيبيعوا نفس المنتج في نفس اللحظة، الاتنين ممكن
    // يقروا نفس الكمية المتاحة، الاتنين يعدّوا إن الكمية كافية، ويحصل بيع
    // بكمية أكبر من المتاح فعليًا (oversell) لأن آخر batch بيكتب فوق الأول
    // بدل ما يخصم من القيمة الحقيقية وقت الكتابة. استخدام runTransaction
    // بيضمن إن القراءة والتحقق والخصم بيحصلوا كوحدة واحدة ذرية (atomic).
    // ✨ ميزة جديدة: لو العميل مش موجود بالفعل (مفيش رقم هاتف مطابق)،
    // يتم إنشاؤه تلقائيًا بدل ما بياناته تفضل موجودة في الفاتورة بس
    // (نفس الأسلوب المستخدم بالفعل عند إنشاء تذكرة صيانة لعميل جديد).
    let customerRefForUpdate = null;
    let isNewCustomer = false;
    const normalizedInvoicePhone = normalizePhone(invoice.phone);
    if (normalizedInvoicePhone && !(DB_IS_TURSO && navigator.onLine === false)) {
      const existingSnap = await getDocs(query(collection(db, 'customers'), where('phone', '==', normalizedInvoicePhone)));
      if (!existingSnap.empty) {
        customerRefForUpdate = existingSnap.docs[0].ref;
      } else {
        customerRefForUpdate = doc(collection(db, 'customers'));
        isNewCustomer = true;
      }
    }

    const transRef = doc(collection(db, 'transactions'));
    const itemsToProcess = foundItem ? [{ ...foundItem, quantity: 1 }] : cart;

    // أي كمية غير صالحة (سالب/كسر/صفر) تتوقف قبل ما نلمس المخزون
    for (const it of itemsToProcess) {
      if (!isValidSaleQty(it.quantity)) throw new Error(`❌ كمية غير صالحة للمنتج ${it.name}`);
      if (!(Number(it.price) >= 0)) throw new Error(`❌ سعر غير صالح للمنتج ${it.name}`);
    }

    // 🧾 بيانات الفاتورة (نفسها في البيع العادي والبيع وقت قطع النت)
    const makeTransactionData = (invId) => {
      const joinedNames = itemsToProcess.map(i => i.name).join(' + ');
      const joinedSerials = itemsToProcess.map(i => i.serialNumber).join(', ');

      const transactionData = { 
        ...calculations, 
        customerName: invoice.customerName,
        // 🛠️ الرقم بيتسجل موحّد (زي العميل) — قبل كده "+2010…" أو بمسافات فالفاتورة مش بتظهر في ملف العميل
        phone: normalizePhone(invoice.phone) || invoice.phone || '',
        email: invoice.email,
        technicianName: invoice.technicianName,
        discount: Number(invoice.discount) || 0,
        discountType: invoice.discountType,
        taxEnabled: invoice.taxEnabled,
        installationFeeId: invoice.installationFeeId || null,
        paymentMethod: invoice.paymentMethod,
        ...(invoice.paymentMethod === 'split' ? { paymentSplit: Object.fromEntries(Object.entries(split).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v > 0)) } : {}),
        ...(discountApproval ? { discountApprovedBy: discountApproval.name, discountApprovedById: discountApproval.id } : {}),
        paymentDetails: invoice.paymentMethod === 'card' ? { cardLastFour: invoice.cardLastFour } :
                       invoice.paymentMethod === 'transfer' ? { bankTransferDetails: invoice.bankTransferDetails } : {},
        notes: invoice.notes,
        type: 'sell', 
        // 🆕 تقسيط/دفعة جزئية - لو الفاتورة اتدفعت بالكامل، totalPaid
        // بيساوي finalTotal وremaining بيبقى صفر (زي ما كانت الحالة
        // الوحيدة قبل كده)
        totalPaid: totalPaidNow,
        remaining: remainingAmount,
        paymentStatus: remainingAmount > 0.01 ? 'partial' : 'paid',
        paymentHistory: invoice.paymentMethod === 'split'
          ? Object.entries(split).filter(([, v]) => Number(v) > 0).map(([method, v]) => ({ amount: Number(v), method, date: new Date().toISOString(), by: appUser.name }))
          : [{
          amount: totalPaidNow,
          method: invoice.paymentMethod,
          date: new Date().toISOString(),
          by: appUser.name
        }],
        // ✨ ميزة جديدة: ربط الفاتورة بتذكرة الصيانة (لو الفاتورة دي طالعة من تذكرة)
        ticketId: invoice.ticketId || null,
        ticketNumber: invoice.ticketNumber || null,
        items: itemsToProcess.map(item => {
          const warrantyMonths = Number(item.warrantyMonths) || 0;
          let warrantyEndDate = null;
          if (!item.isService && !item.underWarranty && warrantyMonths > 0) {
            const end = new Date();
            end.setMonth(end.getMonth() + warrantyMonths);
            warrantyEndDate = ymdLocal(end);
          }
          return {
            ...item,
            underWarranty: item.underWarranty || false,
            isService: item.isService || false,
            warrantyMonths,
            warrantyEndDate
          };
        }),
        itemName: joinedNames, 
        serialNumber: joinedSerials, 
        warehouseId: appUser.assignedWarehouseId || 'main', 
        operator: appUser.name || appUser.email || 'موظف', 
        invoiceNumber: invId, 
        timestamp: serverTimestamp() 
      };
      return transactionData;
    };

    // 📴 مفيش نت: البيع يتسجل على الجهاز ويتبعت لوحده لما النت يرجع (المخزون بيتخصم بـ increment)
    if (DB_IS_TURSO && typeof navigator !== 'undefined' && navigator.onLine === false) {
      invId = `OFF-${String(appUser.assignedWarehouseId || 'main').slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
      const ob = writeBatch(db);
      const qty = new Map();
      itemsToProcess.forEach((it) => { if (!it.isService && !it.noStock) qty.set(it.id, (qty.get(it.id) || 0) + (Number(it.quantity) || 0)); });
      // 🛠️ البيع من غير نت كان بيخصم من غير أي تحقق، فنفس القطعة ممكن تتباع أكتر من الموجود
      // (والرصيد يطلع بالسالب لما النت يرجع). دلوقتي: آخر رصيد شوفناه للصنف ناقص اللي اتباع منه
      // من غير نت على الجهاز ده لحد دلوقتي — ولو مش كفاية البيع بيقف.
      const reserved = readOfflineReserved();
      for (const [id, q] of qty) {
        const line = itemsToProcess.find((it) => it.id === id);
        const known = Number(line?.stockAtAdd);
        if (Number.isFinite(known) && q + (reserved[id] || 0) > known) {
          throw new Error(`❌ مفيش نت ورصيد "${line?.name}" مش كفاية: آخر رصيد معروف ${known}، اتباع منه من غير نت ${reserved[id] || 0}`);
        }
      }
      qty.forEach((q, id) => { reserved[id] = (reserved[id] || 0) + q; });
      writeOfflineReserved(reserved);
      qty.forEach((q, id) => ob.update(doc(db, 'inventory', id), { quantity: increment(-q), updatedAt: serverTimestamp() }));
      ob.set(transRef, { ...makeTransactionData(invId), offline: true });
      ob.commit().catch((e) => console.error('offline sale', e));
      showInfo('📴 مفيش نت: الفاتورة اتسجلت على الجهاز وهتتبعت لوحدها أول ما النت يرجع.');
    } else
    await runTransaction(db, async (transaction) => {
      // 1️⃣ كل القراءات الأول (متطلب أساسي لـ Firestore transactions)
      const invoiceCounter = await readNextInvoiceNumber(transaction);
      invId = invoiceCounter.number;
      // 🛠️ FIX: نفس الصنف ممكن يبقى في أكتر من سطر في الفاتورة (مثلاً قطعة جاية من تذكرة صيانة
      // ونفس القطعة اتضافت يدوي). قبل كده كل سطر كان بيقرا نفس الرصيد ويكتب فوق التاني، فالمخزون كان
      // بيتخصم مرة واحدة بس والتحقق من الكمية المتاحة كان لكل سطر لوحده. دلوقتي بنجمع الكميات لكل صنف.
      const stockLines = new Map();
      for (const item of itemsToProcess) {
        if (item.isService || item.noStock) continue;
        const line = stockLines.get(item.id) || { ref: doc(db, 'inventory', item.id), name: item.name, qty: 0 };
        line.qty += Number(item.quantity) || 0;
        stockLines.set(item.id, line);
      }
      const lines = [...stockLines.values()];
      const itemSnaps = await Promise.all(lines.map(l => transaction.get(l.ref)));

      // 2️⃣ التحقق من توفر الكمية بناءً على أحدث قراءة فعلية داخل نفس الـ transaction
      lines.forEach((line, i) => {
        const itemSnap = itemSnaps[i];
        if (!itemSnap.exists()) {
          throw new Error(`❌ المنتج ${line.name} غير موجود!`);
        }
        const currentQty = itemSnap.data().quantity || 0;
        if (currentQty < line.qty) {
          throw new Error(`❌ الكمية غير كافية للمنتج ${line.name}! المتاح: ${currentQty}, المطلوب: ${line.qty}`);
        }
      });

      // 3️⃣ الكتابات: خصم الكميات + إنشاء الفاتورة + تحديث العميل
      lines.forEach((line, i) => {
        const currentQty = itemSnaps[i].data().quantity || 0;
        transaction.update(line.ref, {
          quantity: currentQty - line.qty,
          updatedAt: serverTimestamp()
        });
      });

      const transactionData = makeTransactionData(invId);

      invoiceCounter.commit();
      transaction.set(transRef, transactionData);

      if (customerRefForUpdate) {
        if (isNewCustomer) {
          transaction.set(customerRefForUpdate, {
            name: invoice.customerName,
            phone: normalizedInvoicePhone,
            email: invoice.email || '',
            searchKey: normalizeSearch(`${invoice.customerName} ${normalizedInvoicePhone}`),
            searchTokens: buildSearchTokens(invoice.customerName, normalizedInvoicePhone),
            createdAt: serverTimestamp(),
            totalPurchases: 1,
            lastPurchase: serverTimestamp()
          });
        } else {
          transaction.update(customerRefForUpdate, {
            totalPurchases: increment(1),
            lastPurchase: serverTimestamp()
          });
        }
      }
    });
    
    await logUserActivity(appUser, 'إصدار فاتورة', `إصدار فاتورة #${invId} للعميل ${invoice.customerName} بقيمة ${calculations.finalTotal} ج`);

    // ✨ ميزة جديدة: ربط التذكرة برقم الفاتورة الناتجة عنها (ربط ثنائي الاتجاه)
    if (invoice.ticketId) {
      try {
        await updateDoc(doc(db, 'tickets', invoice.ticketId), {
          linkedInvoiceNumber: invId,
          linkedInvoiceDate: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } catch (linkError) {
        console.error("Ticket-invoice link error:", linkError);
      }
    }

    // ✨ ميزة جديدة: تسجيل صريح للخصومات على الفواتير (سجل تعديلات الخصومات)
    if ((Number(invoice.discount) || 0) > 0) {
      const discountLabel = invoice.discountType === 'percent'
        ? `${invoice.discount}%`
        : `${invoice.discount} ج`;
      await logUserActivity(
        appUser,
        'تطبيق خصم',
        `تطبيق خصم ${discountLabel} على فاتورة #${invId} للعميل ${invoice.customerName} (قيمة الخصم الفعلية: ${calculations.discountAmount || 0} ج)`
      );
    }

    setInvoiceData({ 
      id: transRef.id,
      items: foundItem ? [{ ...foundItem, quantity: 1 }] : cart,
      ...invoice, 
      ...calculations, 
      // 🛠️ الفاتورة المطبوعة بعد البيع مكانش فيها المدفوع والمتبقي (الدفعة الجزئية تتطبع كأنها مدفوعة كلها)
      totalPaid: totalPaidNow,
      remaining: remainingAmount,
      paymentStatus: remainingAmount > 0.01 ? 'partial' : 'paid',
      ...(invoice.paymentMethod === 'split' ? { paymentSplit: Object.fromEntries(Object.entries(split).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v > 0)) } : {}),
      invoiceNumber: invId, 
      date: new Date().toISOString(),
      operator: appUser.name || appUser.email
    });
    
    handleClearCart();
    setIsPartialPayment(false);
    setAmountPaidNow('');
    setInvoice({ 
      customerName: '', 
      phone: '', 
      email: '',
      discount: 0, 
      discountType: 'value', 
      taxEnabled: true, 
      installationFeeId: '', 
      technicianName: '',
      paymentMethod: 'cash',
      notes: '',
      bankTransferDetails: '',
      cardLastFour: '',
      ticketId: '',
      ticketNumber: '',
      taxRate: undefined
    });
    
    // 📦 الفاتورة المعلّقة اتكملت
    if (heldId) {
      try { await updateDoc(doc(db, 'heldInvoices', heldId), { status: 'completed', completedAt: serverTimestamp(), transactionId: transRef.id, invoiceNumber: invId }); } catch (e) { console.warn('held invoice complete', e); }
      setHeldId(null);
    }
    showSuccess("✅ تم البيع بنجاح");
    setPaymentModal(false);
  } catch(e) { 
    showError(e.message || "❌ فشلت عملية البيع"); 
    console.error(e);
  }
  setGlobalLoading(false);
};

  // ==========================================================================
  // 🖨️ عرض الفاتورة
  // ==========================================================================
  if (invoiceData) {
    return <InvoiceRenderer data={invoiceData} systemSettings={systemSettings} onBack={() => setInvoiceData(null)} />;
  }

  const change = cashReceived - calculations.finalTotal;

  // ==========================================================================
  // 🎨 واجهة المستخدم
  // ==========================================================================
  return (
    <div className="max-w-[1400px] mx-auto" dir="rtl">
      
      {/* ===== مودال الدفع ===== */}
      {paymentModal && (
        <div className="anim-fade fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="إتمام الدفع" className="anim-pop bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <h3 className="font-black text-lg mb-4 text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-700 pb-3">إتمام الدفع</h3>
            
            <div className="space-y-4">
              <div className="bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl">
                <p className="text-sm text-slate-600 dark:text-slate-400">المطلوب</p>
                <p className="text-3xl font-black text-teal-600 dark:text-teal-400">{calculations.finalTotal} ج</p>
              </div>

              {invoice.paymentMethod === 'cash' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">المبلغ المدفوع</label>
                    <input
                      type="number"
                      min="0"
                      aria-label="المبلغ المدفوع"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-center text-lg bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      value={cashReceived}
                      onChange={e => setCashReceived(Number(e.target.value))}
                      onKeyDown={e => { if (e.key === 'Enter' && cashReceived >= calculations.finalTotal) handleCheckout(); }}
                      autoFocus
                    />
                    {/* اختصارات سريعة: المبلغ بالظبط وأقرب مئة/خمسين فوقه */}
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      <button type="button" onClick={() => setCashReceived(calculations.finalTotal)}
                        className="py-2 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                        بالظبط
                      </button>
                      {[50, 100].map(step => {
                        const up = Math.ceil(calculations.finalTotal / step) * step;
                        return (
                          <button key={step} type="button" onClick={() => setCashReceived(up)}
                            className="py-2 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                            {up} ج
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {cashReceived > 0 && (
                    <div className="bg-emerald-50 dark:bg-emerald-900/30 p-4 rounded-xl">
                      <p className="text-sm text-slate-600 dark:text-slate-400">الباقي</p>
                      <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{Math.max(0, change)} ج</p>
                    </div>
                  )}
                </>
              )}

              {invoice.paymentMethod === 'card' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">آخر 4 أرقام من البطاقة</label>
                  <input
                    type="text"
                    maxLength="4"
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-center bg-white dark:bg-slate-900"
                    value={invoice.cardLastFour}
                    onChange={e => setInvoice({...invoice, cardLastFour: e.target.value})}
                  />
                </div>
              )}

              {invoice.paymentMethod === 'split' && (
                <div className="space-y-2">
                  {[['cash', 'كاش'], ['card', 'فيزا / بطاقة'], ['instapay', 'إنستاباي'], ['wallet', 'محفظة']].map(([k, label]) => (
                    <div key={k} className="flex items-center gap-2">
                      <label className="w-28 text-xs font-bold text-slate-500 dark:text-slate-400">{label}</label>
                      <input type="number" min="0" inputMode="decimal" className="flex-1 border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl font-bold text-center bg-white dark:bg-slate-900" value={split[k]} onChange={e => setSplit({ ...split, [k]: e.target.value })} />
                    </div>
                  ))}
                  {(() => { const due = isPartialPayment ? Number(amountPaidNow) || 0 : calculations.finalTotal; const diff = Math.round((due - splitTotal) * 100) / 100; return (
                    <p className={`text-xs font-bold text-center ${Math.abs(diff) < 0.01 ? 'text-emerald-600' : 'text-rose-600'}`}>المجموع {splitTotal} من {due} {Math.abs(diff) < 0.01 ? '✓' : diff > 0 ? `(ناقص ${diff})` : `(زيادة ${-diff})`}</p>
                  ); })()}
                </div>
              )}

              {invoice.paymentMethod === 'transfer' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تفاصيل التحويل</label>
                  <textarea
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-white dark:bg-slate-900"
                    rows="3"
                    value={invoice.bankTransferDetails}
                    onChange={e => setInvoice({...invoice, bankTransferDetails: e.target.value})}
                    placeholder="رقم العملية، اسم البنك، التاريخ..."
                  />
                </div>
              )}

              <div className="flex gap-2 pt-4">
                <button
                  onClick={handleCheckout}
                  disabled={invoice.paymentMethod === 'cash' && cashReceived < calculations.finalTotal}
                  className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 active:scale-[0.98] transition-transform disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  تأكيد الدفع
                </button>
                <button
                  onClick={() => setPaymentModal(false)}
                  className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== مودال إضافة عميل ===== */}
      {showCustomerModal && (
        <div className="anim-fade fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="إضافة عميل جديد" className="anim-pop bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <h3 className="font-black text-lg mb-4 text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-700 pb-3">إضافة عميل جديد</h3>
            <div className="space-y-4">
              <input
                type="text"
                placeholder="اسم العميل *"
                className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 bg-white dark:bg-slate-900"
                value={newCustomer.name}
                onChange={e => setNewCustomer({...newCustomer, name: e.target.value})}
              />
              <input
                type="text"
                placeholder="رقم الهاتف *"
                className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 bg-white dark:bg-slate-900"
                value={newCustomer.phone}
                onChange={e => setNewCustomer({...newCustomer, phone: e.target.value})}
              />
              <input
                type="email"
                placeholder="البريد الإلكتروني"
                className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 bg-white dark:bg-slate-900"
                value={newCustomer.email}
                onChange={e => setNewCustomer({...newCustomer, email: e.target.value})}
              />
              <div className="flex gap-2 pt-4">
                <button
                  onClick={handleAddNewCustomer}
                  className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-teal-700"
                >
                  حفظ وإضافة
                </button>
                <button
                  onClick={() => setShowCustomerModal(false)}
                  className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== مودال QR Code ===== */}
      {showQrModal && (
        <div className="anim-fade fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-sm shadow-2xl">
            <h3 className="font-black text-lg mb-4 text-slate-800 dark:text-white border-b pb-3">رمز QR للفاتورة</h3>
            <div className="flex justify-center mb-4">
              {/* 🛠️ FIX: الـ QR كان بيتولّد من موقع خارجي (api.qrserver.com) فبيانات العميل كانت بتتبعتله — بقى محلي */}
              <QrImage text={qrcode} size={192} className="w-48 h-48" />
            </div>
            <button
              onClick={() => setShowQrModal(false)}
              className="w-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* ===== واجهة POS الرئيسية - عمودين: منطقة العمل + لوحة الدفع الثابتة ===== */}
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2.5 bg-teal-600 text-white rounded-xl shadow-sm">
          <Receipt size={22}/>
        </div>
        <div>
          <h2 className="text-xl font-black text-slate-800 dark:text-white">نقطة البيع</h2>
          <p className="text-xs text-slate-400 dark:text-slate-500">إضافة أصناف وإتمام عملية بيع جديدة</p>
        </div>
        <div className="mr-auto"><ShiftBadge appUser={appUser} /></div>
      </div>

      {/* ✨ تنبيه إن الفاتورة دي مرتبطة بتذكرة صيانة */}
      {invoice.ticketId && (
        <div className="mb-6 bg-teal-50 dark:bg-teal-900/30 border border-teal-200 dark:border-teal-800 rounded-xl p-3 flex items-center gap-2 text-sm">
          <LinkIcon size={16} className="text-teal-600 dark:text-teal-400 shrink-0"/>
          <span className="text-teal-700 dark:text-teal-300 font-bold">
            هذه الفاتورة مرتبطة بتذكرة الصيانة #{invoice.ticketNumber}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-6 items-start">

        {/* ===================== العمود الأساسي: البحث والسلة ===================== */}
        <div className="space-y-6">

          {/* ===== شريط البحث ===== */}
          <form onSubmit={handleSearch} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm flex flex-wrap sm:flex-nowrap gap-3">
            <div className="basis-full sm:basis-auto flex-1 min-w-0 flex items-center bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700 focus-within:border-teal-500 transition-colors">
              <Search className="mr-4 text-slate-400 shrink-0" size={20}/>
              <input 
                className="flex-1 min-w-0 border-none bg-transparent p-3.5 outline-none text-lg font-mono tracking-wide text-slate-700 dark:text-slate-300 placeholder-slate-300 dark:placeholder-slate-600" 
                placeholder="مرر الباركود أو اكتب رقم المنتج..." 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
                autoFocus 
              />
            </div>
            <input
              type="number"
              min="1"
              className="w-20 border border-slate-200 dark:border-slate-700 rounded-xl text-center font-bold bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-white outline-none focus:border-teal-500"
              value={sellQty}
              onChange={e => setSellQty(sanitizeQty(e.target.value))}
            />
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 rounded-xl font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors flex items-center gap-2"
              title="مسح باركود بالكاميرا"
            >
              <ScanLine size={18}/> مسح
            </button>
            <button 
              type="submit" 
              className="flex-1 sm:flex-none justify-center py-3 sm:py-0 bg-teal-600 text-white px-6 rounded-xl font-bold text-sm shadow-sm hover:bg-teal-700 transition-colors flex items-center gap-2"
            >
              <Search size={18}/> إضافة
            </button>
          </form>
          {showScanner && (
            <BarcodeScannerModal
              onDetected={(code) => { setShowScanner(false); setSearch(code); handleSearch(null, code); }}
              onClose={() => setShowScanner(false)}
            />
          )}

          {/* ===== السلة ===== */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
            <div className="bg-slate-50 dark:bg-slate-900/50 px-5 py-3.5 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
              <h3 className="font-black text-slate-800 dark:text-white flex items-center gap-2">
                السلة
                {cart.length > 0 && (
                  <span key={cart.length} className="anim-pop bg-teal-600 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
                    {cart.length}
                  </span>
                )}
              </h3>
              {cart.length > 0 && (
                <button
                  onClick={handleClearCart}
                  className="text-rose-500 hover:text-rose-700 text-xs font-bold flex items-center gap-1"
                >
                  <X size={14}/> تفريغ السلة
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-slate-300 dark:text-slate-600">
                <Receipt size={40} className="mb-3 opacity-50 anim-float"/>
                <p className="text-sm font-bold text-slate-400 dark:text-slate-500">السلة فاضية</p>
                <p className="text-xs mt-1">ابحث عن صنف بالباركود أو الاسم فوق عشان تضيفه</p>
              </div>
            ) : (
              <div className="max-h-[50vh] overflow-y-auto custom-scrollbar divide-y divide-slate-50 dark:divide-slate-700/50">
                {cart.map((item, idx) => (
                  <div key={idx} className="anim-slide-in flex items-center justify-between gap-3 p-4 hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.isService ? 'bg-violet-50 dark:bg-violet-900/30 text-violet-500' : 'bg-teal-50 dark:bg-teal-900/30 text-teal-500'}`}>
                        {(item.isService || item.fromTicket) ? <LinkIcon size={16}/> : <Receipt size={16}/>}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 dark:text-white text-sm truncate">{item.name}</p>
                        <p className="text-xs text-slate-400 dark:text-slate-500 font-mono">{item.serialNumber} {item.quantity > 1 ? `× ${item.quantity}` : ''}</p>
                      </div>
                    </div>

                    {!item.isService && (
                      <label className="flex items-center gap-1.5 cursor-pointer shrink-0" title="تحت الضمان">
                        <input
                          type="checkbox"
                          checked={item.underWarranty || false}
                          onChange={(e) => {
                            const updatedCart = [...cart];
                            updatedCart[idx] = { ...updatedCart[idx], underWarranty: e.target.checked };
                            setCart(updatedCart);
                          }}
                          className="w-4 h-4 accent-emerald-600"
                        />
                        <span className={`text-[10px] font-bold whitespace-nowrap ${item.underWarranty ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                          ضمان
                        </span>
                      </label>
                    )}

                    {!item.isService && !item.underWarranty && (
                      <input
                        type="number"
                        min="0"
                        placeholder="أشهر"
                        value={item.warrantyMonths || ''}
                        onChange={(e) => {
                          const updatedCart = [...cart];
                          updatedCart[idx] = { ...updatedCart[idx], warrantyMonths: Number(e.target.value) || 0 };
                          setCart(updatedCart);
                        }}
                        title="مدة ضمان هذا المنتج بالشهور"
                        className="w-14 border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 text-xs text-center bg-slate-50 dark:bg-slate-900 shrink-0"
                      />
                    )}

                    <span className={`font-black shrink-0 w-24 text-left ${item.underWarranty ? 'text-emerald-500 dark:text-emerald-400' : 'text-slate-800 dark:text-white'}`}>
                      {item.underWarranty ? '0 ج' : `${(item.price * item.quantity).toLocaleString()} ج`}
                    </span>

                    <button
                      onClick={() => handleRemoveFromCart(item)}
                      className="text-slate-300 dark:text-slate-600 hover:text-rose-500 shrink-0"
                    >
                      <X size={18}/>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 📦 الفواتير المعلّقة على قطع الغيار */}
          {heldList.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-amber-200 dark:border-amber-800 p-4 space-y-2">
              <h4 className="font-black text-sm">📦 فواتير معلّقة على قطع الغيار ({heldList.length})</h4>
              {heldList.map((h) => {
                const lab = HELD_INVOICE_LABELS[h.status] || { text: h.status, icon: '' };
                return (
                  <div key={h.id} className="flex flex-wrap items-center gap-2 text-xs border-t border-slate-100 dark:border-slate-700 pt-2">
                    <span className="font-bold">{h.customerName || '—'}</span>
                    <span className="text-slate-500">{(h.cart || []).map((l) => l.name).join('، ').slice(0, 60)}</span>
                    <span className={`px-2 py-0.5 rounded-full font-bold ${h.status === 'ready' ? 'bg-emerald-100 text-emerald-700' : h.status === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{lab.icon} {lab.text}</span>
                    {h.status === 'rejected' && h.rejectReason && <span className="text-rose-600">({h.rejectReason})</span>}
                    {h.status === 'ready' && (
                      <button type="button" onClick={() => resumeHeld(h)} className="mr-auto px-3 py-1 rounded-lg bg-teal-600 text-white font-bold">كمّل الفاتورة</button>
                    )}
                    {h.status !== 'ready' && (
                      <button type="button" onClick={() => cancelHeld(h)} className="mr-auto px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 font-bold">إلغاء</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 🛒 اقتراحات "بيتشتروا مع بعض" (من تاريخ مبيعات المخزن) */}
          <PosSuggestions cart={cart} warehouseId={appUser?.assignedWarehouseId || 'main'} onAdd={(serial) => handleSearch(null, serial)} />
        </div>

        {/* ===================== لوحة الدفع الجانبية (ثابتة أثناء التمرير) ===================== */}
        <div className="lg:sticky lg:top-6 space-y-4">

          {/* ===== معلومات العميل ===== */}
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm space-y-4">
            <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-wide">بيانات العميل</h3>
            <div>
              <div className="relative flex gap-2">
                <div className="flex-1 relative">
                  <User className="absolute right-3 top-3 text-slate-400" size={18}/>
                  <input 
                    className="w-full border border-slate-200 dark:border-slate-700 pr-10 p-3 rounded-xl font-bold focus:border-teal-500 outline-none text-sm bg-slate-50 dark:bg-slate-900/60" 
                    placeholder="اسم العميل" 
                    value={invoice.customerName} 
                    onChange={e => {
                      setInvoice({...invoice, customerName: e.target.value});
                      setShowCustomerSuggestions(true);
                    }}
                    onFocus={() => setShowCustomerSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 150)}
                    autoComplete="off"
                    required
                  />
                  {/* ✨ قائمة اقتراحات العملاء الموجودين فعليًا */}
                  {showCustomerSuggestions && invoice.customerName.trim().length >= 2 && (
                    <div className="absolute z-20 top-full mt-1 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg max-h-60 overflow-y-auto">
                      {searchingCustomers ? (
                        <div className="p-3 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                          <Loader2 size={14} className="animate-spin"/> جاري البحث...
                        </div>
                      ) : customerSuggestions.length > 0 ? (
                        <>
                          <div className="px-3 py-1.5 text-[10px] text-slate-400 border-b border-slate-100 dark:border-slate-700">
                            عملاء موجودين فعلاً - اضغط للاختيار
                          </div>
                          {customerSuggestions.map(c => (
                            <button
                              type="button"
                              key={c.id}
                              onClick={() => { handleSelectCustomer(c); setShowCustomerSuggestions(false); }}
                              className="w-full text-right px-3 py-2 hover:bg-teal-50 dark:hover:bg-teal-900/30 flex items-center justify-between gap-2 border-b border-slate-50 dark:border-slate-700/50 last:border-0"
                            >
                              <span className="font-bold text-sm">{c.name}</span>
                              <span className="text-xs text-slate-400 font-mono" dir="ltr">{c.phone}</span>
                            </button>
                          ))}
                        </>
                      ) : (
                        <div className="p-3 text-center text-xs text-slate-400">
                          مفيش عميل بهذا الاسم - هيتم اعتباره عميل جديد تلقائيًا عند إتمام البيع
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setShowCustomerModal(true)}
                  className="px-3 bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 rounded-xl hover:bg-teal-100 dark:hover:bg-teal-900/50"
                  title="إضافة عميل جديد"
                >
                  <UserPlus size={18}/>
                </button>
              </div>
              
              {recentCustomers.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {recentCustomers.map(c => (
                    <button
                      key={c.id}
                      onClick={() => handleSelectCustomer(c)}
                      className="text-[10px] bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 px-2 py-1 rounded-md hover:bg-teal-100 dark:hover:bg-teal-900/50 hover:text-teal-700 dark:hover:text-teal-300"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <div className="relative">
                <Phone className="absolute right-3 top-3 text-slate-400" size={18}/>
                <input 
                  className="w-full border border-slate-200 dark:border-slate-700 pr-10 p-3 rounded-xl font-bold font-mono focus:border-teal-500 outline-none text-sm bg-slate-50 dark:bg-slate-900/60" 
                  placeholder="رقم الهاتف" 
                  value={invoice.phone} 
                  onChange={e => setInvoice({...invoice, phone: e.target.value})} 
                />
              </div>
            </div>
          </div>

          {/* ===== خيارات الفاتورة ===== */}
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm space-y-3">
            <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-wide">تفاصيل الفاتورة</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الفني</label>
                <select 
                  className="w-full p-2.5 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900/60 font-bold text-xs outline-none focus:border-teal-500" 
                  value={invoice.technicianName} 
                  onChange={e => setInvoice({...invoice, technicianName: e.target.value})}
                >
                  <option value="">-- بدون فني --</option>
                  {(systemSettings.technicians || []).map((t, idx) => <option key={idx} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الخصم</label>
                <div className="flex bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <input 
                    type="number" 
                    className="flex-1 w-0 p-2.5 outline-none font-bold text-center text-rose-600 dark:text-rose-400 text-sm bg-transparent" 
                    value={invoice.discount} 
                    onChange={e => setInvoice({...invoice, discount: e.target.value})} 
                    min="0"
                    max={invoice.discountType === 'percent' ? 100 : undefined}
                    placeholder="0"
                  />
                  <select 
                    className="bg-slate-100 dark:bg-slate-800 px-2 font-bold text-xs border-r border-slate-200 dark:border-slate-700 outline-none" 
                    value={invoice.discountType} 
                    onChange={e => setInvoice({...invoice, discountType: e.target.value})}
                  >
                    <option value="value">ج.م</option>
                    <option value="percent">%</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الرسوم</label>
                <select 
                  className="w-full p-2.5 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900/60 font-bold text-xs outline-none focus:border-teal-500" 
                  value={invoice.installationFeeId} 
                  onChange={e => setInvoice({...invoice, installationFeeId: e.target.value})}
                >
                  <option value="">بدون رسوم</option>
                  {(systemSettings.installationFees || []).map(f => <option key={f.id} value={f.id}>{f.label} (+{f.value} ج)</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">طريقة الدفع</label>
                <select 
                  className="w-full p-2.5 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900/60 font-bold text-xs outline-none focus:border-teal-500" 
                  value={invoice.paymentMethod}
                  onChange={e => setInvoice({...invoice, paymentMethod: e.target.value})}
                >
                  <option value="cash">نقداً</option>
                  <option value="card">بطاقة</option>
                  <option value="transfer">تحويل بنكي</option>
                  <option value="instapay">إنستاباي</option>
                  <option value="wallet">محفظة (فودافون كاش...)</option>
                  <option value="split">تقسيم على أكتر من طريقة</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الضريبة</label>
                <button 
                  type="button" 
                  onClick={() => setInvoice({...invoice, taxEnabled: !invoice.taxEnabled})} 
                  className={`w-full p-2.5 rounded-xl font-bold text-xs transition-all border ${invoice.taxEnabled ? 'bg-teal-600 border-teal-600 text-white' : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'}`}
                >
                  {invoice.taxEnabled ? 'مطبقة' : 'غير مطبقة'}
                </button>
              </div>
            </div>
          </div>

          {/* ===== عرض الإجماليات وزرار الدفع ===== */}
          <div className="bg-teal-900 text-white p-6 rounded-2xl shadow-lg border-t-4 border-emerald-500 space-y-4">
            <div className="text-xs font-bold text-teal-100 space-y-1.5">
              <p className="flex justify-between"><span>المجموع الفرعي</span><span className="text-white">{calculations.subtotal}</span></p>
              {calculations.discountAmount > 0 && 
                <p className="flex justify-between text-rose-300"><span>الخصم</span><span>-{calculations.discountAmount.toFixed(1)}</span></p>
              }
              <p className="flex justify-between"><span>الضريبة</span><span className="text-white">+{calculations.taxAmount.toFixed(1)}</span></p>
              {calculations.installAmount > 0 && 
                <p className="flex justify-between"><span>الرسوم</span><span className="text-white">+{calculations.installAmount}</span></p>
              }
              {calculations.servicesAmount > 0 && 
                <p className="flex justify-between text-emerald-300"><span>الخدمات</span><span className="text-white">+{calculations.servicesAmount}</span></p>
              }
            </div>
            <div className="border-t border-teal-800 pt-4 flex items-end justify-between">
              <p className="text-[11px] text-teal-200">الصافي للدفع</p>
              <span className="text-4xl font-black text-emerald-400 tracking-tighter">
                <AnimatedNumber value={calculations.finalTotal} /> <span className="text-sm font-normal">ج.م</span>
              </span>
            </div>

            {/* 🆕 دفعة جزئية (تقسيط) - العميل يدفع جزء دلوقتي والباقي بعدين */}
            <div className="border-t border-teal-800 pt-3 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPartialPayment}
                  onChange={e => { setIsPartialPayment(e.target.checked); setAmountPaidNow(''); }}
                  className="w-4 h-4 accent-emerald-500"
                />
                <span className="text-xs font-bold text-teal-200">دفعة جزئية (تقسيط) - العميل يدفع جزء دلوقتي بس</span>
              </label>
              {isPartialPayment && (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max={calculations.finalTotal}
                    placeholder="المبلغ المدفوع الآن"
                    value={amountPaidNow}
                    onChange={e => setAmountPaidNow(e.target.value)}
                    className="flex-1 bg-teal-950/60 border border-teal-800 text-white placeholder-teal-400 p-2.5 rounded-lg text-sm outline-none focus:border-emerald-500"
                  />
                  <span className="text-xs text-amber-300 font-bold whitespace-nowrap shrink-0">
                    متبقي: {Math.max(0, calculations.finalTotal - (Number(amountPaidNow) || 0)).toLocaleString()} ج
                  </span>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <button 
                onClick={handleProcessPayment}
                disabled={cart.length === 0 && !foundItem}
                className="flex-1 bg-emerald-500 text-white py-3.5 rounded-xl font-bold text-base shadow-md hover:bg-emerald-600 transition-colors flex justify-center items-center gap-2 disabled:opacity-50"
              >
                <CheckCircle size={22}/> إتمام البيع
              </button>
              <button 
                onClick={handleGenerateQR}
                disabled={calculations.finalTotal === 0}
                className="px-5 bg-teal-700 hover:bg-teal-600 text-white py-3.5 rounded-xl font-bold shadow-md transition-colors disabled:opacity-50"
                title="توليد QR للفاتورة"
              >
                <ImageIcon size={22}/>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
// ==========================================================================
// 🏪 مخزن المرتجعات المتكامل - Returns Manager
// ==========================================================================
