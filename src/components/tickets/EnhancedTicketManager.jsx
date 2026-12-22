import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { DB_IS_TURSO } from '../../utils/serverSession';
import { collection, getDocs, getDoc, doc, query, where, orderBy, onSnapshot, limit, startAfter } from 'firebase/firestore';
import { Users, Receipt, Download, Plus, Edit, Trash2, History, Bell, Loader2, X, ChevronLeft, ChevronRight, Eye, MessageSquare, RotateCcw } from 'lucide-react';
import { StatusSelectComp } from './StatusSelectComp';
import { TICKET_STATUSES, TICKET_TERMINAL_STATUSES } from '../../constants/tickets';
import { SignatureModal } from '../common/SignaturePad';
import { db } from '../../firebase/config';
import { useDebounce } from '../../hooks/useDebounce';
import { showError, showSuccess } from '../../utils/alerts';
import { sendWebhookNotification } from '../../utils/communications';
import { formatDate } from '../../utils/format';
import { buildQueryTokens, normalizePhone, normalizeSearch } from '../../utils/search';
import { getTicketSLAInfo } from '../../utils/ticketHelpers';

import { PartsHoldBadge } from './PartsHoldBadge';
import { useIntent } from '../../hooks/useIntent';
import { parseHash, setHash } from '../../utils/router';
import { TicketSparePartsModal } from './TicketSparePartsModal';
import { TicketFullModal } from './TicketFullModal';
import { TicketAddModal } from './TicketAddModal';
import { useTicketActions } from './useTicketActions';
import { useTicketFaultCodes } from './useTicketFaultCodes';
import { useTicketForms } from './useTicketForms';
import { useTicketComments } from './useTicketComments';

/** @param {Record<string, any>} props */
export function EnhancedTicketManager({ systemSettings, setGlobalLoading, appUser, warehouseMap, onGenerateInvoice }) {
  const [tickets, setTickets] = useState([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 700);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [showSparePartsModal, setShowSparePartsModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [ticketHistory, setTicketHistory] = useState([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [selectedItems, setSelectedItems] = useState(new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState('');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignData, setAssignData] = useState({ technician: '', center: '', callCenter: '' });
  const [showFullTicketModal, setShowFullTicketModal] = useState(false);
  const [fullTicketView, setFullTicketView] = useState(null);
  const [ticketTab, setTicketTab] = useState('summary');
  const [ticketFormErrors, setTicketFormErrors] = useState(/** @type {string[]} */ ([]));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [ticketComments, setTicketComments] = useState([]);
  const [newComment, setNewComment] = useState('');
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentText, setEditingCommentText] = useState('');

  // STATE لإدارة التعديل
  const [editingTicket, setEditingTicket] = useState(null);
  const [editFormData, setEditFormData] = useState({
    id: '', ticketNumber: '', customerName: '', customerPhone: '', secondPhone: '', landline: '',
    customerEmail: '', customerAddress: '', governorate: '', city: '', device: '', deviceType: '',
    deviceModel: '', deviceSerial: '', issue: '', status: '', priority: '', warrantyStatus: '',
    warrantyPeriod: '', ticketType: '', source: '', nearestBranch: '', assignedTechnician: '',
    assignedMaintenanceCenter: '', assignedCallCenter: '', estimatedCost: 0, estimatedDuration: '',
    notes: '', tags: [], sparePartsWithCost: '', sparePartsWithoutCost: '', invoiceDate: '',
    deliveryDate: '', maintenanceEndDate: '', maintenanceEndTime: '',
    deliveryTime: '',
    followUpAccessibility: 0,
  followUpMaintenanceTime: 0,
  followUpCenterDealing: 0,
  followUpDeliveryProcedures: 0,
  followUpRepurchase: '',
  followUpNotes: '',
  followUpDate: '',
  followUpBy: ''
});
  

  // النظام الجديد (5 مستويات)
  const [selectedProductId, setSelectedProductId] = useState('');
  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedMainFaultId, setSelectedMainFaultId] = useState('');
  const [selectedSubFaultId, setSelectedSubFaultId] = useState('');
  // 🆕 نص البحث في خانة "المنتج" - بقت قابلة للكتابة بدل السكرول في ليستة طويلة
  const [productSearchInput, setProductSearchInput] = useState('');
  
  const [products, setProducts] = useState([]);
  const [models, setModels] = useState([]);
  const [mainFaults, setMainFaults] = useState([]);
  const [subFaults, setSubFaults] = useState([]);

  // 🆕 نفس نظام الأكواد المرتبطة (منتج → موديل → كود رئيسي → كود فرعي)
  // بس لسياق التعديل، منفصل عن سياق إنشاء تذكرة جديدة عشان متتعارضش
  // القوائم مع بعض لو الاتنين اتفتحوا في لحظات مختلفة.
  const [editProductSearchInput, setEditProductSearchInput] = useState('');
  const [editSelectedProductId, setEditSelectedProductId] = useState('');
  const [editSelectedModelId, setEditSelectedModelId] = useState('');
  const [editSelectedMainFaultId, setEditSelectedMainFaultId] = useState('');
  const [editSelectedSubFaultId, setEditSelectedSubFaultId] = useState('');
  const [editModels, setEditModels] = useState([]);
  const [editMainFaults, setEditMainFaults] = useState([]);
  const [editSubFaults, setEditSubFaults] = useState([]);

  // 🆕 البحث عن قطع غيار حقيقية من المخزون لإضافتها للتذكرة (بدل خانة
  // نص حرة)، عشان تتربط فعليًا بالفاتورة لاحقًا وتتخصم من المخزون صح.
  const [sparePartSearch, setSparePartSearch] = useState('');
  const [sparePartResults, setSparePartResults] = useState([]);
  const [searchingSpareParts, setSearchingSpareParts] = useState(false);

  // باقي الـ State
  const [technicians, setTechnicians] = useState([]);
  const [maintenanceCenters, setMaintenanceCenters] = useState([]);
  const [callCenters, setCallCenters] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  
  const [filterWarranty, setFilterWarranty] = useState('all');
  const [filterTicketType, setFilterTicketType] = useState('all');
  const [filterSource, setFilterSource] = useState('all');
  const [filterBranch, setFilterBranch] = useState('all');
  
  // ✅ إضافة فلتر جديد لمركز الصيانة
  const [filterMaintenanceCenter, setFilterMaintenanceCenter] = useState('all');
  
  // بيانات التذكرة الجديدة
  // 🆕 قطع غيار بيتم اختيارها وقت إنشاء التذكرة نفسها (قبل ما التذكرة
  // تتحفظ أصلًا) - بتتضاف فعليًا لما التذكرة تتحفظ، بدل ما تنتظر لحد ما
  // تفتح التذكرة تاني بعد الحفظ.
  const [newTicketSpareParts, setNewTicketSpareParts] = useState([]);
  const linkSeqRef = useRef(0); // آخر طلب ربط كود منتج (عشان نتجاهل النتايج القديمة)

  const [newTicket, setNewTicket] = useState({
    customerId: '', customerName: '', customerPhone: '', secondPhone: '', landline: '',
    customerEmail: '', customerAddress: '', governorate: '', city: '',
    device: '', deviceType: '', deviceModel: '', deviceSerial: '',
    mainFaultCode: '', mainFaultDescription: '',
    subFaultCode: '', subFaultDescription: '',
    // 🆕 إمكانية إضافة أكتر من كود عطل رئيسي/فرعي لنفس التذكرة - الأول
    // بيتسجل في mainFaultCode/subFaultCode (زي القديم)، والباقي هنا
    additionalFaults: [],
    productCode: '',
    // الحالة فاضية: الموظف لازم يختارها (كانت «إنشاء» تلقائي)
    issue: '', status: '', priority: 'medium',
    warrantyStatus: '', warrantyPeriod: '', ticketType: '', source: '', nearestBranch: '',
    assignedTechnician: '', assignedMaintenanceCenter: '', assignedCallCenter: '',
    estimatedCost: 0, estimatedDuration: '', notes: '', spareParts: [], tags: [],
    sparePartsWithCost: '', sparePartsWithoutCost: '',
    invoiceDate: '', deliveryDate: '', maintenanceEndDate: '', maintenanceEndTime: '',
    deliveryTime: '',
    followUp: {
    accessibility: 0,        // سهولة الوصول الى الشركة (1-10)
    maintenanceTime: 0,      // تقييم وقت الصيانة (1-10)
    centerDealing: 0,        // التعامل داخل مركز الصيانة (1-10)
    deliveryProcedures: 0,   // سهولة اجراءات التسليم والاستلام (1-10)
    repurchase: ''          // شراء منتجات نوفال مرة أخرى (yes/no)
  },
  
  followUpNotes: '',        // ملاحظات إضافية عن التقييم
  followUpDate: '',         // تاريخ التقييم
  followUpBy: ''            // من قام بالتقييم
});
  

  const TICKETS_PAGE_SIZE = 30;
  const [, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  // 🆕 ترقيم صفحات حقيقي بدل "تحميل المزيد" - بنخزن مؤشر (cursor) لكل صفحة
  // زرناها عشان نقدر نرجع لأي صفحة سابقة بسرعة من غير ما نعيد تحميلها من الأول
  const [currentTicketsPage, setCurrentTicketsPage] = useState(1);
  const ticketsPageCursorsRef = useRef({ 1: null });
  const [loadingData, setLoadingData] = useState(false);
  const [exportingTickets, setExportingTickets] = useState(false);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [showOverdueOnly, setShowOverdueOnly] = useState(false);

  // ✨ ميزة جديدة: فلترة التذاكر المتأخرة عن SLA فقط
  // 🆕 تذكيرات المتابعة المستحقة (ميعادها جه ولسه متعملتش، والتذكرة لسه مفتوحة)
  const [showDueRemindersOnly, setShowDueRemindersOnly] = useState(false);
  const [signatureFor, setSignatureFor] = useState(null); // { ticketId, newStatus } - مودال توقيع التسليم
  const [reminderAtInput, setReminderAtInput] = useState('');
  const [reminderNoteInput, setReminderNoteInput] = useState('');
  const isReminderDue = (t) => !!t.reminderAt && !t.reminderDone && !TICKET_TERMINAL_STATUSES.includes(t.status) && new Date(t.reminderAt) <= new Date();
  const dueReminders = useMemo(() => tickets.filter(isReminderDue), [tickets]);
  // 📦 فلتر التذاكر حسب قطع الغيار المطلوبة من المخزن الرئيسي
  const [partsHoldFilter, setPartsHoldFilter] = useState('');
  const partsHoldCounts = useMemo(() => tickets.reduce((a, t) => { const st = t.partsHold?.status; if (st && !TICKET_TERMINAL_STATUSES.includes(t.status)) a[st] = (a[st] || 0) + 1; return a; }, {}), [tickets]);
  const displayedTickets = useMemo(() => {
    let list = tickets;
    if (showOverdueOnly) list = list.filter(t => getTicketSLAInfo(t, systemSettings?.ticketSLA)?.level === 'overdue');
    if (showDueRemindersOnly) list = list.filter(isReminderDue);
    if (partsHoldFilter) list = list.filter(t => t.partsHold?.status === partsHoldFilter && !TICKET_TERMINAL_STATUSES.includes(t.status));
    return list;
  }, [tickets, showOverdueOnly, showDueRemindersOnly, partsHoldFilter, systemSettings?.ticketSLA]);
  // قائمة دايمًا بالتذاكر المتأخرة (مش متأثرة بفلتر العرض) - لاستخدامها في زرار إرسال التنبيه
  const overdueTickets = useMemo(() => {
    return tickets.filter(t => getTicketSLAInfo(t, systemSettings?.ticketSLA)?.level === 'overdue');
  }, [tickets, systemSettings?.ticketSLA]);
  const [filterTechnician, setFilterTechnician] = useState('all');
  const [, setFilterTag] = useState('all');
  const [dateRange, setDateRange] = useState({ from: '', to: '' });

  // ========== الثوابت ==========
  const WARRANTY_PERIODS = [
    { value: '6_months', label: '6 شهور' }, { value: '1_year', label: 'سنة' },
    { value: '2_years', label: 'سنتين' }, { value: '3_years', label: '3 سنوات' },
    { value: '5_years', label: '5 سنوات' }
  ];

  const TICKET_TYPES = [
    { value: 'complaint', label: 'شكوى' }, { value: 'inquiry', label: 'استفسار' },
    { value: 'spare_parts', label: 'قطع غيار' }, { value: 'replacement', label: 'طلب استبدال' },
    { value: 'purchase', label: 'طلب شراء' }, { value: 'after_sales', label: 'ما بعد البيع' },
    { value: 'maintenance', label: 'صيانة' }
  ];

  const TICKET_SOURCES = [
    { value: 'hotline', label: 'HOTLINE' }, { value: 'facebook', label: 'Facebook' },
    { value: 'whatsapp', label: 'WhatsApp' }, { value: 'friend_referral', label: 'اقتراح صديق' },
    { value: 'store_visit', label: 'زيارة المتجر' }, { value: 'phone_call', label: 'مكالمة هاتفية' }
  ];

  const WARRANTY_OPTIONS = [
    { value: 'in_warranty', label: 'داخل الضمان' }, { value: 'out_of_warranty', label: 'خارج الضمان' },
    { value: 'unidentified', label: 'غير معرف' }, { value: 'repair_invoice', label: 'فاتورة اصلاح' }
  ];

  const BRANCH_OPTIONS = systemSettings?.branches || [{ value: 'main', label: 'الفرع الرئيسي' }];

  // ========== تحميل المنتجات والموديلات وأكواد الأعطال ==========
  useEffect(() => {
    const loadProducts = async () => {
      try {
        const snap = await getDocs(collection(db, 'products'));
        setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (error) {
        console.error("Error loading products:", error);
      }
    };
    loadProducts();
  }, []);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!selectedProductId) {
      setModels([]);
      setSelectedModelId('');
      return;
    }
    const q = query(collection(db, 'models'), where('productId', '==', selectedProductId));
    const unsub = onSnapshot(q, (snap) => {
      setModels(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [selectedProductId]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!selectedModelId) {
      setMainFaults([]);
      setSelectedMainFaultId('');
      return;
    }
    const q = query(collection(db, 'mainFaultCodes'), where('modelId', '==', selectedModelId));
    const unsub = onSnapshot(q, (snap) => {
      setMainFaults(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [selectedModelId]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!selectedMainFaultId) {
      setSubFaults([]);
      setSelectedSubFaultId('');
      return;
    }
    const q = query(collection(db, 'subFaultCodes'), where('mainFaultId', '==', selectedMainFaultId));
    const unsub = onSnapshot(q, (snap) => {
      setSubFaults(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [selectedMainFaultId]);

  // 🆕 نفس سلسلة تحميل موديل/كود رئيسي/كود فرعي، بس لسياق التعديل
  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!editSelectedProductId) {
      setEditModels([]);
      setEditSelectedModelId('');
      return;
    }
    const q = query(collection(db, 'models'), where('productId', '==', editSelectedProductId));
    const unsub = onSnapshot(q, (snap) => {
      setEditModels(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [editSelectedProductId]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!editSelectedModelId) {
      setEditMainFaults([]);
      setEditSelectedMainFaultId('');
      return;
    }
    const q = query(collection(db, 'mainFaultCodes'), where('modelId', '==', editSelectedModelId));
    const unsub = onSnapshot(q, (snap) => {
      setEditMainFaults(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [editSelectedModelId]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    if (!editSelectedMainFaultId) {
      setEditSubFaults([]);
      setEditSelectedSubFaultId('');
      return;
    }
    const q = query(collection(db, 'subFaultCodes'), where('mainFaultId', '==', editSelectedMainFaultId));
    const unsub = onSnapshot(q, (snap) => {
      setEditSubFaults(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [editSelectedMainFaultId]);




  // 🆕 كود المنتج المرتبط بكود العطل (لو موجود) بيتراجع تلقائيًا في
  // المخزون عشان نعرف نضيف قطعة الغيار المرتبطة بيه تلقائيًا، من غير
  // ما المستخدم يدوّر عليها يدوي.
  const whName = (id) => (typeof warehouseMap?.[id] === 'string' ? warehouseMap[id] : warehouseMap?.[id]?.name) || (id === 'main' ? 'المخزن الرئيسي' : id);









  // ========== البحث عن العملاء ==========
  // 🛠️ كان بيحمّل كل العملاء (آلاف المستندات) مع كل فتح لصفحة التذاكر. دلوقتي بنبحث عند
  // الكتابة بس: رقم (بداية الهاتف) أو كلمات الاسم (searchTokens)، بحد أقصى 10 نتائج.
  const debouncedCustomerSearch = useDebounce(customerSearch, 350);
  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    const term = normalizeSearch(debouncedCustomerSearch);
    if (term.length < 2) { setCustomers([]); return undefined; }
    let cancelled = false;
    const run = async () => {
      try {
        const col = collection(db, 'customers');
        const isNumeric = /^[\d+\s-]+$/.test(term);
        const q = isNumeric
          ? query(col, where('phone', '>=', normalizePhone(term)), where('phone', '<=', normalizePhone(term) + '\uf8ff'), limit(10))
          : query(col, where('searchTokens', 'array-contains-any', buildQueryTokens(term)), limit(10));
        const snap = await getDocs(q);
        if (!cancelled) setCustomers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (error) {
        console.error('Error searching customers:', error);
      }
    };
    run();
    return () => { cancelled = true; };
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [debouncedCustomerSearch]);

  const filteredCustomers = customerSearch.trim().length >= 2 ? customers : [];


  // ========== جلب الفنيين ومراكز الصيانة من systemSettings ==========
  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    setTechnicians(systemSettings?.technicians || []);
    
    const centers = (systemSettings?.maintenanceCenters || []).map(center => 
      typeof center === 'string' ? { id: center, name: center, value: center } : center
    );
    setMaintenanceCenters(centers);
    
    const fetchCallCenters = async () => {
      try {
        const snap = await getDocs(query(
          collection(db, 'employees'), 
          where('role', '==', 'call_center'), 
          where('isDisabled', '==', false)
        ));
        setCallCenters(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (error) {
        console.error("Error fetching call centers:", error);
        setCallCenters([]);
      }
    };
    fetchCallCenters();
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [systemSettings]);

  // ========== تحميل التذاكر ==========
  // ==========================================================================
// 📦 تحميل التذاكر مع صلاحيات متقدمة وفلتر مركز الصيانة
// 🆕 FIX: بدل "تحميل المزيد" اللي بتراكم كل التذاكر في الذاكرة، دلوقتي
// بنحمّل صفحة واحدة بس (30 تذكرة) في كل مرة، ونحتفظ بمؤشر (cursor) لكل
// صفحة اتزارت عشان المستخدم يقدر يتنقل بين الصفحات (التالي/السابق) بسرعة
// ==========================================================================
const loadTickets = useCallback(async (targetPage = 1) => {
  setLoadingData(true);
  try {
    let constraints = [orderBy('updatedAt', 'desc')];

    // ✅ التحكم في البيانات حسب صلاحيات المستخدم
    // إذا كان المستخدم لديه صلاحية viewAllTickets أو هو أدمن، يرى كل التذاكر
    // وإلا يرى فقط تذاكر مركزه المخصص
    const canViewAllTickets = appUser.role === 'admin' || appUser.permissions?.viewAllTickets === true;
    
    // 🛠️ على Turso السيرفر هو اللي بيحدد التذاكر المسموحة (تذاكر فرعك + اللي عملتها + اللي عليك كفني أو
    // كمركز صيانة). الفلتر بالفرع هنا كان بيخفي كل ده، وموظف «بدون فرع» كان بيشوف «مفيش تذاكر» خالص.
    if (!canViewAllTickets && !DB_IS_TURSO) {
      constraints.push(where('assignedCenter', '==', appUser.assignedWarehouseId || 'main'));
    }

    // الفلاتر المحددة من قبل المستخدم
    if (filterStatus !== 'all') constraints.push(where('status', '==', filterStatus));
    if (filterPriority !== 'all') constraints.push(where('priority', '==', filterPriority));

    // 🛠️ FIX: البحث كان بيتفلتر محليًا بعد تحميل 30 تذكرة بس (آخر صفحة)،
    // فأي تذكرة أقدم مش موجودة في الـ 30 دول كانت تختفي من نتائج البحث
    // حتى لو مطابقة تمامًا. دلوقتي البحث بيستخدم searchTokens على مستوى
    // Firestore نفسه، فبيشمل كل التذاكر مش بس الصفحة المحمّلة حاليًا.
    const ticketQueryTokens = buildQueryTokens(debouncedSearch);
    if (ticketQueryTokens.length > 0) {
      constraints.push(where('searchTokens', 'array-contains-any', ticketQueryTokens));
    }

    const cursorForPage = ticketsPageCursorsRef.current[targetPage];
    if (targetPage > 1 && cursorForPage) constraints.push(startAfter(cursorForPage));
    constraints.push(limit(TICKETS_PAGE_SIZE));

    let q = query(collection(db, 'tickets'), ...constraints);
    const snap = await getDocs(q);
    let fetched = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    // تدقيق AND محلي (array-contains-any بيرجّع تطابق أي كلمة OR)، ودعم
    // التذاكر القديمة اللي معندهاش searchTokens لسه (fallback للحقول الأصلية)
    if (ticketQueryTokens.length > 0) {
      fetched = fetched.filter(t => {
        const haystack = (t.searchTokens && t.searchTokens.length > 0)
          ? t.searchTokens.join(' ')
          : normalizeSearch(`${t.customerName || ''} ${t.customerPhone || ''} ${t.ticketNumber || ''} ${t.assignedTechnician || ''} ${t.assignedMaintenanceCenter || ''} ${t.device || ''} ${t.deviceSerial || ''} ${t.deviceModel || ''} ${t.productCode || ''} ${t.issue || ''} ${t.notes || ''}`);
        return ticketQueryTokens.every(tok => haystack.includes(tok));
      });
    }

    // الفلاتر المحلية
    if (filterWarranty !== 'all') {
      fetched = fetched.filter(t => t.warrantyStatus === filterWarranty);
    }
    if (filterTicketType !== 'all') {
      fetched = fetched.filter(t => t.ticketType === filterTicketType);
    }
    if (filterSource !== 'all') {
      fetched = fetched.filter(t => t.source === filterSource);
    }
    if (filterBranch !== 'all') {
      fetched = fetched.filter(t => t.nearestBranch === filterBranch);
    }
    if (filterTechnician !== 'all') {
      fetched = fetched.filter(t => t.assignedTechnician === filterTechnician);
    }
    
    // ✅ فلتر جديد: مركز الصيانة
    if (filterMaintenanceCenter !== 'all') {
      fetched = fetched.filter(t => t.assignedMaintenanceCenter === filterMaintenanceCenter);
    }
    
    // فلترة التاريخ
    if (dateRange.from) {
      const fromDate = new Date(dateRange.from);
      fromDate.setHours(0, 0, 0, 0);
      fetched = fetched.filter(t => {
        const d = t.createdAt?.toDate?.() || new Date(t.createdAt);
        return d >= fromDate;
      });
    }
    if (dateRange.to) {
      const toDate = new Date(dateRange.to);
      toDate.setHours(23, 59, 59, 999);
      fetched = fetched.filter(t => {
        const d = t.createdAt?.toDate?.() || new Date(t.createdAt);
        return d <= toDate;
      });
    }

    // ✅ كل صفحة بتستبدل التذاكر المعروضة بدل ما تتراكم فوق بعض
    setTickets(fetched);
    setCurrentTicketsPage(targetPage);

    const lastVisible = snap.docs[snap.docs.length - 1] || null;
    setLastDoc(lastVisible);
    setHasMore(snap.docs.length === TICKETS_PAGE_SIZE);
    // نخزّن مؤشر بداية الصفحة الجاية عشان نقدر نروح لها لاحقًا (ref مش state
    // عشان منعملش recreate لـ loadTickets نفسها كل مرة، ده كان ممكن يسبب loop)
    if (snap.docs.length === TICKETS_PAGE_SIZE) {
      ticketsPageCursorsRef.current[targetPage + 1] = lastVisible;
    }
  } catch (e) {
    console.error(e);
    showError("فشل جلب التذاكر: " + e.message);
  }
  setLoadingData(false);
}, [appUser, debouncedSearch, filterStatus, filterPriority, filterWarranty, 
    filterTicketType, filterSource, filterBranch, filterTechnician, filterMaintenanceCenter, dateRange]);

  useEffect(() => {
    let cleanup;
    const timer = setTimeout(() => { cleanup = (() => {
    ticketsPageCursorsRef.current = { 1: null };
    loadTickets(1);
  })(); }, 0);
    return () => { clearTimeout(timer); if (typeof cleanup === 'function') cleanup(); };
  }, [loadTickets]);



  // ========== دوال التحديد ==========
  const toggleSelectItem = (itemId) => {
    const newSelected = new Set(selectedItems);
    if (newSelected.has(itemId)) {
      newSelected.delete(itemId);
    } else {
      newSelected.add(itemId);
    }
    setSelectedItems(newSelected);
  };

  const toggleSelectAll = () => {
    if (selectedItems.size === tickets.length && tickets.length > 0) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(tickets.map(t => t.id)));
    }
  };

  // ========== فتح التذكرة كاملة ==========
  const openFullTicket = (ticket) => {
  // ✅ كل الخصائص داخل setFullTicketView
  setFullTicketView({
    ...ticket,
    followUp: ticket.followUp || {
      accessibility: 0,
      maintenanceTime: 0,
      centerDealing: 0,
      deliveryProcedures: 0,
      repurchase: ''
    },
    followUpNotes: ticket.followUpNotes || '',
    followUpDate: ticket.followUpDate || '',
    followUpBy: ticket.followUpBy || ''
  });
  
  setReminderAtInput(ticket.reminderAt || '');
  setReminderNoteInput(ticket.reminderNote || '');
  setTicketComments(ticket.comments || []);
  setNewComment('');
  setEditingCommentId(null);
  setEditingCommentText('');
  setTicketTab('summary');
  setShowFullTicketModal(true);
};

  // 🔀 فتح تذكرة من البحث السريع / مركز المهام، أو فتح تذكرة جديدة (مع بيانات جاهزة)
  useIntent('ticket', async ({ id }) => {
    try {
      const snap = await getDoc(doc(db, 'tickets', id));
      if (snap.exists()) openFullTicket({ id: snap.id, ...snap.data() });
      else showError('التذكرة دي مش موجودة');
    } catch { showError('معرفتش أفتح التذكرة'); }
  });
  // 🔗 لينك التذكرة المفتوحة (#/tickets/<id>): «رجوع» بيقفلها، والتحديث/المشاركة بيفتحها تاني
  const openTicketId = showFullTicketModal ? fullTicketView?.id : null;
  useEffect(() => {
    const h = parseHash();
    if (h.view !== 'tickets') return;
    if (openTicketId && h.id !== openTicketId) setHash('tickets', openTicketId);
    else if (!openTicketId && h.id) setHash('tickets', null, { replace: true });
  }, [openTicketId]);
  useEffect(() => {
    const onPop = () => { const h = parseHash(); if (h.view === 'tickets' && !h.id) setShowFullTicketModal(false); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useIntent('ticket-new', ({ prefill }) => {
    if (prefill) setNewTicket((p) => ({ ...p, ...prefill }));
    setShowAddModal(true);
  });






  // ========== تحديث حالة التذكرة ==========
  // 🆕 التسليم للعميل بيطلب توقيع المستلم الأول (ممكن يتخطّاه). باقي الحالات بتتغير مباشرة.
  const SIGNATURE_STATUSES = ['delivered_to_customer', 'rejected_and_delivered', 'delivered_asc'];























  // ========== ألوان مساعدة ==========
  const getPriorityColor = (p) => {
    if (p === 'high') return 'text-rose-600 bg-rose-50 dark:bg-rose-900/30';
    if (p === 'medium') return 'text-amber-600 bg-amber-50 dark:bg-amber-900/30';
    return 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30';
  };

  const resetFilters = () => {
    setFilterStatus('all');
    setFilterPriority('all');
    setFilterWarranty('all');
    setFilterTicketType('all');
    setFilterSource('all');
    setFilterBranch('all');
    setFilterTechnician('all');
    setFilterMaintenanceCenter('all'); // ✅ إعادة تعيين فلتر مركز الصيانة
    setFilterTag('all');
    setDateRange({ from: '', to: '' });
    setSearch('');
  };

  // ====================== RENDER ======================
  // إجراءات التذكرة: الحالة، القطع، الدفع، التعيين، التقييم، الحذف
  const { handleUpdateStatus, trackingOpts, makeRatingToken, confirmSignature, saveReminder, completeReminder, copyRatingLink, sendRatingWhatsApp, handleAddSparePart, handleRemoveSparePart, handleAddPayment, handleAssign, handleGenerateInvoice, handleBulkDelete } = useTicketActions({ SIGNATURE_STATUSES, appUser, assignData, bulkDeleteConfirm, callCenters, currentTicketsPage, editingTicket, fullTicketView, loadTickets, onGenerateInvoice, reminderAtInput, reminderNoteInput, selectedItems, setAssignData, setBulkDeleteConfirm, setEditingTicket, setFullTicketView, setGlobalLoading, setLastDoc, setSelectedItems, setSelectedTicket, setShowAssignModal, setShowBulkDeleteModal, setSignatureFor, setTickets, systemSettings, tickets, warehouseMap });

  // أكواد الأعطال وربط القطع بالكود واختيار العميل في فورم التذكرة
  const { handleEditSelectSubFault, handleSearchSparePart, initEditFaultSelection, handleSelectSubFault, handleAddNewTicketSparePart, handleRemoveNewTicketSparePart, handleNewTicketSparePartQtyChange, handleAddAnotherFault, handleRemoveAdditionalFault, resetSelections, selectCustomer } = useTicketFaultCodes({ appUser, editMainFaults, editSelectedMainFaultId, editSelectedModelId, editSelectedProductId, editSubFaults, editingTicket, handleAddSparePart, linkSeqRef, mainFaults, newTicket, newTicketSpareParts, selectedMainFaultId, selectedModelId, selectedProductId, selectedSubFaultId, setCustomerSearch, setEditFormData, setEditProductSearchInput, setEditSelectedMainFaultId, setEditSelectedModelId, setEditSelectedProductId, setEditSelectedSubFaultId, setNewTicket, setNewTicketSpareParts, setProductSearchInput, setSearchingSpareParts, setSelectedMainFaultId, setSelectedModelId, setSelectedProductId, setSelectedSubFaultId, setShowCustomerDropdown, setSparePartResults, setSparePartSearch, sparePartSearch, subFaults, whName });

  // إنشاء وتعديل التذكرة
  const { handleAddTicket, handleViewHistory, closeEditModal, openEditModal, handleUpdateTicket } = useTicketForms({ setTicketFormErrors, appUser, currentTicketsPage, editFormData, editingTicket, fullTicketView, initEditFaultSelection, loadTickets, makeRatingToken, newTicket, newTicketSpareParts, resetSelections, setEditFormData, setEditingTicket, setFullTicketView, setGlobalLoading, setLastDoc, setNewTicket, setNewTicketSpareParts, setSelectedTicket, setShowAddModal, setShowFullTicketModal, setShowHistoryModal, setTicketHistory, trackingOpts });

  // التعليقات وتصدير التذاكر
  const { handleExportAllFilteredTickets, addComment, editComment, deleteComment } = useTicketComments({ WARRANTY_PERIODS, appUser, dateRange, debouncedSearch, editingCommentText, filterBranch, filterMaintenanceCenter, filterPriority, filterSource, filterStatus, filterTechnician, filterTicketType, filterWarranty, fullTicketView, newComment, setEditingCommentId, setEditingCommentText, setExportingTickets, setNewComment, setTicketComments, showOverdueOnly, systemSettings, ticketComments });

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden text-right" dir="rtl">
      
      {/* ===== مودال إضافة تذكرة ===== */}
      {/* مودال إنشاء تذكرة جديدة */}
      <TicketAddModal ctx={{ ticketFormErrors, appUser, TICKET_SOURCES, TICKET_TYPES, WARRANTY_PERIODS, callCenters, customerSearch, filteredCustomers, handleAddAnotherFault, handleAddNewTicketSparePart, handleAddTicket, handleNewTicketSparePartQtyChange, handleRemoveAdditionalFault, handleRemoveNewTicketSparePart, handleSearchSparePart, handleSelectSubFault, mainFaults, models, newTicket, newTicketSpareParts, productSearchInput, products, searchingSpareParts, selectCustomer, selectedMainFaultId, selectedModelId, selectedProductId, selectedSubFaultId, setCustomerSearch, setNewTicket, setProductSearchInput, setSelectedMainFaultId, setSelectedModelId, setSelectedProductId, setSelectedSubFaultId, setShowAddModal, setShowCustomerDropdown, setSparePartSearch, showAddModal, showCustomerDropdown, sparePartResults, sparePartSearch, subFaults, systemSettings, warehouseMap }} />

      {/* ===== مودال فتح التذكرة كاملة ===== */}
      {/* التذكرة المفتوحة بالتفاصيل (التبويبات: البيانات/الحساب/المتابعة/الأدوات) */}
      <TicketFullModal ctx={{ handleAddPayment, TICKET_SOURCES, TICKET_TYPES, WARRANTY_OPTIONS, WARRANTY_PERIODS, addComment, appUser, callCenters, closeEditModal, completeReminder, copyRatingLink, deleteComment, editComment, editFormData, editMainFaults, editModels, editProductSearchInput, editSelectedMainFaultId, editSelectedModelId, editSelectedProductId, editSelectedSubFaultId, editSubFaults, editingCommentId, editingCommentText, editingTicket, fullTicketView, handleAddSparePart, handleEditSelectSubFault, handleGenerateInvoice, handleRemoveSparePart, handleSearchSparePart, handleUpdateStatus, handleUpdateTicket, newComment, openEditModal, products, reminderAtInput, reminderNoteInput, saveReminder, searchingSpareParts, sendRatingWhatsApp, setEditFormData, setEditProductSearchInput, setEditSelectedMainFaultId, setEditSelectedModelId, setEditSelectedProductId, setEditSelectedSubFaultId, setEditingCommentId, setEditingCommentText, setFullTicketView, setNewComment, setReminderAtInput, setReminderNoteInput, setSelectedTicket, setShowAssignModal, setShowFullTicketModal, setShowSparePartsModal, setSparePartResults, setSparePartSearch, setTicketTab, setTickets, showFullTicketModal, sparePartResults, sparePartSearch, systemSettings, ticketComments, ticketTab, warehouseMap }} />

      {/* ===== مودال تعيين مسؤولين ===== */}
      {showAssignModal && selectedTicket && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-md shadow-2xl">
            <h3 className="font-black text-lg mb-4 text-slate-800 dark:text-white">تعيين مسؤولين للتذكرة #{selectedTicket.ticketNumber}</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1">الفني</label>
                <select className="w-full border p-3 rounded-xl bg-white dark:bg-slate-900 font-bold" value={assignData.technician} onChange={e => setAssignData({...assignData, technician: e.target.value})}>
                  <option value="">-- اختر --</option>
                  {technicians.map((tech, idx) => <option key={idx} value={tech}>{tech}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">مركز الصيانة</label>
                <select className="w-full border p-3 rounded-xl bg-white dark:bg-slate-900 font-bold" value={assignData.center} onChange={e => setAssignData({...assignData, center: e.target.value})}>
                  <option value="">-- اختر --</option>
                  {maintenanceCenters.map(center => <option key={center.id} value={center.name}>{center.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الكول سنتر</label>
                <select className="w-full border p-3 rounded-xl bg-white dark:bg-slate-900 font-bold" value={assignData.callCenter} onChange={e => setAssignData({...assignData, callCenter: e.target.value})}>
                  <option value="">-- اختر --</option>
                  {callCenters.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
              <div className="flex gap-2 pt-4">
                <button onClick={() => handleAssign(selectedTicket.id)} className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold">حفظ</button>
                <button onClick={() => { setShowAssignModal(false); setAssignData({ technician: '', center: '', callCenter: '' }); }} className="flex-1 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-bold">إلغاء</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== مودال قطع الغيار ===== */}
      {/* مودال إضافة قطع غيار لتذكرة موجودة */}
      <TicketSparePartsModal ctx={{ handleAddPayment, handleAddSparePart, handleRemoveSparePart, handleSearchSparePart, searchingSpareParts, selectedTicket, setShowSparePartsModal, setSparePartResults, setSparePartSearch, showSparePartsModal, sparePartResults, sparePartSearch, warehouseMap }} />

      {/* ===== مودال سجل التذكرة ===== */}
      {showHistoryModal && selectedTicket && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-2xl shadow-2xl max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl">سجل التذكرة #{selectedTicket.ticketNumber}</h3>
              <button aria-label="إغلاق" onClick={() => setShowHistoryModal(false)} className="hover:text-rose-600"><X size={24}/></button>
            </div>
            <div className="space-y-4">
              {ticketHistory.map((event, idx) => (
                <div key={idx} className="relative pr-6 pb-4 border-r-2 border-teal-200 dark:border-teal-800 last:border-0">
                  <div className="absolute right-[-5px] top-0 w-3 h-3 rounded-full bg-teal-600"></div>
                  <p className="text-xs text-slate-400">{formatDate(event.timestamp)}</p>
                  <p className="font-bold">{event.action}</p>
                  {event.details && <p className="text-sm text-slate-600">{event.details}</p>}
                  <p className="text-xs text-teal-500 mt-1">بواسطة: {event.by}</p>
                </div>
              ))}
              {ticketHistory.length === 0 && <p className="text-center text-slate-400 py-8">مفيش سجل</p>}
            </div>
          </div>
        </div>
      )}

      {/* ===== مودال الحذف المجمع ===== */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-md shadow-2xl">
            <h3 className="font-black text-lg mb-2 text-rose-600 flex items-center gap-2">
              <Trash2 size={20}/> حذف مجمع للتذاكر
            </h3>
            <p className="text-sm mb-4">حذف <span className="font-bold text-rose-600">{selectedItems.size}</span> تذكرة بشكل نهائي</p>
            <input className="w-full border p-3 rounded-xl font-bold mb-4 bg-white dark:bg-slate-900" placeholder="اكتب 'حذف' للتأكيد" value={bulkDeleteConfirm} onChange={e => setBulkDeleteConfirm(e.target.value)} />
            <div className="flex gap-2">
              <button onClick={handleBulkDelete} disabled={bulkDeleteConfirm !== 'حذف'} className="flex-1 bg-rose-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">تأكيد</button>
              <button onClick={() => { setShowBulkDeleteModal(false); setBulkDeleteConfirm(''); }} className="flex-1 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-bold">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {signatureFor && (
        <SignatureModal
          title="توقيع العميل على الاستلام"
          subtitle={`تذكرة ${(tickets.find(t => t.id === signatureFor.ticketId) || fullTicketView)?.ticketNumber || ''}`}
          onSave={(sig, name) => confirmSignature(signatureFor.ticketId, signatureFor.newStatus, sig, name)}
          onSkip={() => confirmSignature(signatureFor.ticketId, signatureFor.newStatus, null, '')}
          onCancel={() => setSignatureFor(null)}
        />
      )}

      {/* ===== رأس الصفحة ===== */}
      <div className="p-5 border-b flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 dark:bg-slate-900/50">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-black flex items-center gap-2">
            <MessageSquare className="text-teal-600" size={20}/> تذاكر الصيانة
          </h2>
          <span className="bg-teal-100 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 px-3 py-1 rounded-lg text-xs">{displayedTickets.length} تذكرة</span>
          <button
            onClick={() => setShowOverdueOnly(prev => !prev)}
            className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors ${
              showOverdueOnly
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100'
            }`}
            title="عرض التذاكر المتأخرة عن SLA فقط"
          >
            {showOverdueOnly ? 'إلغاء فلتر المتأخرة' : 'المتأخرة فقط'}
          </button>
          {[['waiting', 'متوقفة على القطع', 'bg-amber-600', 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'], ['ready', 'القطع وصلت', 'bg-emerald-600', 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'], ['rejected', 'القطع اترفضت', 'bg-rose-600', 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300']].map(([st, label, on, off]) => partsHoldCounts[st] ? (
            <button key={st} type="button" onClick={() => setPartsHoldFilter(prev => prev === st ? '' : st)}
              className={`px-3 py-1 rounded-lg text-xs font-bold ${partsHoldFilter === st ? `${on} text-white` : off}`}>
              {label} ({partsHoldCounts[st]})
            </button>
          ) : null)}
          {dueReminders.length > 0 && (
            <button
              onClick={() => setShowDueRemindersOnly(prev => !prev)}
              className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors ${showDueRemindersOnly ? 'bg-amber-600 text-white' : 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100'}`}
              title="تذكيرات المتابعة المستحقة"
            >
              <Bell size={12}/> {showDueRemindersOnly ? 'إلغاء فلتر التذكيرات' : `${dueReminders.length} تذكير متابعة`}
            </button>
          )}
          {/* ✨ ميزة جديدة: إرسال تنبيه بالتذاكر المتأخرة عن SLA لأي شخص مسؤول (نفس رابط تنبيهات التذاكر) */}
          {systemSettings?.ticketNotifications?.webhookUrl && overdueTickets.length > 0 && (
            <button
              onClick={async () => {
                const ok = await sendWebhookNotification(systemSettings.ticketNotifications.webhookUrl, {
                  type: 'sla_overdue_alert',
                  triggeredAt: new Date().toISOString(),
                  count: overdueTickets.length,
                  tickets: overdueTickets.map(t => ({
                    ticketNumber: t.ticketNumber,
                    customerName: t.customerName,
                    priority: t.priority,
                    assignedTechnician: t.assignedTechnician || ''
                  }))
                });
                if (ok) showSuccess("تم إرسال تنبيه التذاكر المتأخرة");
                else showError("فشل إرسال التنبيه");
              }}
              className="px-3 py-1 rounded-lg text-xs font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100 flex items-center gap-1"
            >
              <Bell size={12}/> إرسال تنبيه بالمتأخرة ({overdueTickets.length})
            </button>
          )}
        </div>
        
        <div className="flex flex-wrap gap-2">
          {selectedItems.size > 0 && (
            <button onClick={() => setShowBulkDeleteModal(true)} className="bg-rose-50 dark:bg-rose-900/30 text-rose-700 px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2">
              <Trash2 size={14}/> حذف {selectedItems.size}
            </button>
          )}
          
          <input className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900 w-40" placeholder="بحث شامل..." value={search} onChange={e => setSearch(e.target.value)} />
          
          {/* 📱 الفلاتر على الموبايل ورا زرار (كانت واخدة الشاشة كلها قبل ما التذاكر تظهر) */}
          <button type="button" onClick={() => setFiltersOpen((v) => !v)} className="md:hidden px-3 py-2 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
            {filtersOpen ? 'إخفاء الفلاتر' : 'فلاتر'}
          </button>
          <div className={`${filtersOpen ? 'flex' : 'hidden'} md:contents flex-wrap gap-2 w-full`}>
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
            <option value="all">كل الحالات</option>
            {TICKET_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
            <option value="all">كل الأولويات</option>
            <option value="high">عالية</option>
            <option value="medium">متوسطة</option>
            <option value="low">منخفضة</option>
          </select>
          
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterWarranty} onChange={e => setFilterWarranty(e.target.value)}>
            <option value="all">كل الضمانات</option>
            {WARRANTY_OPTIONS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
          </select>
          
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterTicketType} onChange={e => setFilterTicketType(e.target.value)}>
            <option value="all">كل الأنواع</option>
            {TICKET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterSource} onChange={e => setFilterSource(e.target.value)}>
            <option value="all">كل المصادر</option>
            {TICKET_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          
          {/* ✅ فلتر مركز الصيانة الجديد */}
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterMaintenanceCenter} onChange={e => setFilterMaintenanceCenter(e.target.value)}>
            <option value="all">كل مراكز الصيانة</option>
            {maintenanceCenters.map(center => (
              <option key={center.id} value={center.name}>{center.name}</option>
            ))}
          </select>
          
          <select className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900" value={filterTechnician} onChange={e => setFilterTechnician(e.target.value)}>
            <option value="all">كل الفنيين</option>
            {technicians.map(tech => (
              <option key={tech} value={tech}>{tech}</option>
            ))}
          </select>
          </div>
          
          <button 
            onClick={handleExportAllFilteredTickets}
            disabled={exportingTickets}
            className="px-3 py-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 rounded-lg text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 flex items-center gap-2 disabled:opacity-50"
            title="تصدير تقرير تفصيلي شامل لكل التذاكر المطابقة للفلاتر الحالية (مش بس الصفحة الظاهرة)"
          >
            {exportingTickets ? <Loader2 size={14} className="animate-spin"/> : <Download size={14}/>}
            {exportingTickets ? 'جاري التصدير...' : 'تصدير تقرير تفصيلي'}
          </button>

          <button onClick={resetFilters} className="px-3 py-2 bg-slate-100 dark:bg-slate-700 rounded-lg text-xs font-bold">
            <RotateCcw size={14}/>
          </button>
          
          <button onClick={() => setShowAddModal(true)} className="bg-teal-600 text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-teal-700 flex items-center gap-2">
            <Plus size={14}/> تذكرة جديدة
          </button>
        </div>
        
        <div className="flex gap-2 w-full sm:w-auto">
          <input type="date" aria-label="من تاريخ" className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500" value={dateRange.from} onChange={e => setDateRange({...dateRange, from: e.target.value})} />
          <input type="date" aria-label="إلى تاريخ" className="border p-2 rounded-lg text-xs bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500" value={dateRange.to} onChange={e => setDateRange({...dateRange, to: e.target.value})} />
        </div>
      </div>

      {/* 📱 على الموبايل: كروت بدل جدول عريض محتاج سحب بالعرض */}
      <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-700">
        {displayedTickets.length === 0 && !loadingData && <p className="p-10 text-center text-slate-400">مفيش تذاكر</p>}
        {displayedTickets.map((t) => {
          const sla = getTicketSLAInfo(t, systemSettings?.ticketSLA);
          return (
            <div key={t.id} role="button" tabIndex={0} onClick={(e) => { if (/** @type {HTMLElement} */ (e.target).closest('select,button,input')) return; openFullTicket(t); }}
              onKeyDown={(e) => { if (e.key === 'Enter') openFullTicket(t); }}
              className="p-4 active:bg-slate-50 dark:active:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-teal-600 dark:text-teal-400">{t.ticketNumber || t.id.slice(0, 8)}</p>
                  <p className="font-bold text-slate-800 dark:text-white truncate">{t.customerName || '-'}</p>
                  <p className="text-xs text-slate-500 truncate">{t.deviceModel || t.device || '-'} · <span dir="ltr">{t.customerPhone}</span></p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${getPriorityColor(t.priority)}`}>{t.priority === 'high' ? 'عالية' : t.priority === 'medium' ? 'متوسطة' : 'منخفضة'}</span>
                  {sla?.level === 'overdue' && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">متأخرة {Math.abs(Math.round(sla.hoursRemaining))} س</span>}
                </div>
              </div>
              {t.partsHold?.status && <div className="mt-2"><PartsHoldBadge hold={t.partsHold} /></div>}
              <div className="mt-3 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex-1"><StatusSelectComp value={t.status} onChange={handleUpdateStatus} ticketId={t.id} /></div>
                {t.assignedTechnician && <span className="text-[11px] text-slate-500 truncate max-w-[40%]">الفني: {t.assignedTechnician}</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* ===== جدول التذاكر ===== */}
      <div className="hidden md:block overflow-x-auto max-h-[70vh] custom-scrollbar">
        <table className="w-full text-right text-sm">
          <thead className="bg-white dark:bg-slate-900 border-b text-slate-500 dark:text-slate-400 font-bold text-[11px] uppercase sticky top-0">
            <tr>
              <th className="p-3 w-10">
                <input type="checkbox" className="w-4 h-4 accent-teal-600" checked={selectedItems.size === tickets.length && tickets.length > 0} onChange={toggleSelectAll} />
              </th>
              <th className="p-3">رقم التذكرة</th>
              <th className="p-3">العميل</th>
              <th className="p-3">الهاتف</th>
              <th className="p-3">الموديل</th>
              <th className="p-3">النوع</th>
              <th className="p-3">الحالة</th>
              <th className="p-3">الأولوية</th>
              <th className="p-3">SLA</th>
              <th className="p-3">الضمان</th>
              <th className="p-3">المصدر</th>
              <th className="p-3">مركز الصيانة</th>
              <th className="p-3">الفني</th>
              <th className="p-3">آخر تحديث</th>
              <th className="p-3 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50 dark:divide-slate-700 font-medium text-xs">
            {displayedTickets.length === 0 && !loadingData ? (
              <tr>
                <td colSpan={15} className="p-10 text-center text-slate-400">مفيش تذاكر</td>
              </tr>
            ) : (
              displayedTickets.map(t => (
                <tr 
                  key={t.id} 
                  className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer" 
                  onClick={(e) => {
                    // ✅ منع فتح التذكرة إذا كان العنصر المضغوط هو select أو زر أو أي عنصر تفاعلي
                    if (
                      /** @type {HTMLElement} */ (e.target).closest('select') || 
                      /** @type {HTMLElement} */ (e.target).closest('button') || 
                      /** @type {HTMLElement} */ (e.target).closest('input[type="checkbox"]') ||
                      /** @type {HTMLElement} */ (e.target).closest('a')
                    ) {
                      return;
                    }
                    openFullTicket(t);
                  }}
                >
                  <td className="p-3" onClick={e => e.stopPropagation()}>
                    <input type="checkbox" className="w-4 h-4 accent-teal-600" checked={selectedItems.has(t.id)} onChange={() => toggleSelectItem(t.id)} />
                  </td>
                  <td className="p-3 font-mono font-bold text-teal-600 dark:text-teal-400">{t.ticketNumber || t.id.slice(0,8)}{t.partsHold?.status && <div className="mt-1"><PartsHoldBadge hold={t.partsHold} /></div>}</td>
                  <td className="p-3 font-bold">{t.customerName}</td>
                  <td className="p-3 font-mono" dir="ltr">{t.customerPhone}</td>
                  <td className="p-3">{t.deviceModel || t.device || '-'}</td>
                  <td className="p-3">{TICKET_TYPES.find(tt => tt.value === t.ticketType)?.label || '-'}</td>
                  <td className="p-3" onClick={e => e.stopPropagation()}>
                    <StatusSelectComp value={t.status} onChange={handleUpdateStatus} ticketId={t.id} />
                  </td>
                  <td className="p-3">
                    <span className={`px-2 py-1 rounded-full text-[11px] font-bold ${getPriorityColor(t.priority)}`}>
                      {t.priority === 'high' ? 'عالية' : t.priority === 'medium' ? 'متوسطة' : 'منخفضة'}
                    </span>
                  </td>
                  <td className="p-3">
                    {(() => {
                      const sla = getTicketSLAInfo(t, systemSettings?.ticketSLA);
                      if (!sla) return '-';
                      if (sla.level === 'completed') {
                        return <span className="px-2 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">تمت</span>;
                      }
                      if (sla.level === 'overdue') {
                        return <span className="px-2 py-1 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300">متأخرة {Math.abs(Math.round(sla.hoursRemaining))} س</span>;
                      }
                      if (sla.level === 'due_soon') {
                        return <span className="px-2 py-1 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">باقي {Math.round(sla.hoursRemaining)} س</span>;
                      }
                      return <span className="px-2 py-1 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">في الموعد</span>;
                    })()}
                  </td>
                  <td className="p-3">{WARRANTY_OPTIONS.find(w => w.value === t.warrantyStatus)?.label || '-'}</td>
                  <td className="p-3">{TICKET_SOURCES.find(s => s.value === t.source)?.label || '-'}</td>
                  <td className="p-3 font-bold text-amber-600 dark:text-amber-400">{t.assignedMaintenanceCenter || '-'}</td>
                  <td className="p-3">{t.assignedTechnician || '-'}</td>
                  <td className="p-3 text-[11px]">{formatDate(t.updatedAt || t.createdAt)}</td>
                  <td className="p-3 text-center" onClick={e => e.stopPropagation()}>
                    <div className="flex justify-center gap-1">
                      <button onClick={(e) => { e.stopPropagation(); openFullTicket(t); }} className="p-1.5 bg-teal-50 dark:bg-teal-900/30 text-teal-600 rounded hover:bg-teal-100" title="فتح">
                        <Eye size={14}/>
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); setSelectedTicket(t); setShowAssignModal(true); }} className="p-1.5 bg-amber-50 dark:bg-amber-900/30 text-amber-600 rounded hover:bg-amber-100" title="تعيين">
                        <Users size={14}/>
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); handleViewHistory(t); }} className="p-1.5 bg-purple-50 dark:bg-purple-900/30 text-purple-600 rounded hover:bg-purple-100" title="سجل">
                        <History size={14}/>
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); handleGenerateInvoice(t); }} className="p-1.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded hover:bg-emerald-100" title="فاتورة">
                        <Receipt size={14}/>
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); openEditModal(t); }} className="p-1.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded hover:bg-emerald-100" title="تعديل">
                        <Edit size={14}/>
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        
        {/* 🆕 ترقيم صفحات حقيقي بدل "تحميل المزيد" */}
        {!loadingData && (tickets.length > 0 || currentTicketsPage > 1) && (
          <div className="p-4 flex items-center justify-center gap-3 bg-slate-50 dark:bg-slate-900/50 border-t">
            <button
              onClick={() => loadTickets(currentTicketsPage - 1)}
              disabled={currentTicketsPage <= 1}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              <ChevronRight size={14}/> السابق
            </button>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 px-2">
              صفحة {currentTicketsPage}
            </span>
            <button
              onClick={() => loadTickets(currentTicketsPage + 1)}
              disabled={!hasMore}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              التالي <ChevronLeft size={14}/>
            </button>
          </div>
        )}
        {loadingData && tickets.length > 0 && (
          <div className="p-4 text-center text-xs text-slate-400">
            <Loader2 size={16} className="animate-spin inline-block"/>
          </div>
        )}
      </div>
    </div>
  );
}



// ==========================================================================
// 👥 إدارة المستخدمين المحسنة (مع صلاحيات تفصيلية وتحكم كامل)
// ==========================================================================
