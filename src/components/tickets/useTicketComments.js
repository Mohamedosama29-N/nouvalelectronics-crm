import { getTicketSLAInfo } from '../../utils/ticketHelpers';
import { DB_IS_TURSO } from '../../utils/serverSession';
import { TICKET_STATUSES } from '../../constants/tickets';
import { formatDate } from '../../utils/format';
import { buildQueryTokens, normalizeSearch } from '../../utils/search';
import { orderBy, where, startAfter, limit, getDocs, query, collection, updateDoc, doc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { showError, showSuccess } from '../../utils/alerts';
import { exportToExcel } from '../../utils/exportUtils';
import { showUndo } from '../../utils/undo';

// التعليقات وتصدير التذاكر
// (اتنقلت من EnhancedTicketManager.jsx زي ما هي — الحالة والدوال التانية بتيجي من الشاشة في ctx)
export function useTicketComments(ctx) {
  const {
    WARRANTY_PERIODS, appUser, dateRange, debouncedSearch, editingCommentText, filterBranch, filterMaintenanceCenter, filterPriority, filterSource, filterStatus, filterTechnician, filterTicketType, filterWarranty, fullTicketView, newComment, setEditingCommentId, setEditingCommentText, setExportingTickets, setNewComment, setTicketComments, showOverdueOnly, systemSettings, ticketComments,
  } = ctx;

  // 🛠️ FIX: بدل ما التصدير ياخد بس الـ 30 تذكرة الظاهرة في الصفحة الحالية،
  // دلوقتي بيجيب كل التذاكر المطابقة لنفس الفلاتر المطبّقة حاليًا من قاعدة
  // البيانات مباشرة (مش من الصفحة المعروضة بس)، بنفس منطق الفلترة المستخدم
  // في loadTickets بالظبط، وبيلف على كل الصفحات لحد ما يجيب الكل.
  const buildTicketExportRow = (t) => {
    const sla = getTicketSLAInfo(t, systemSettings?.ticketSLA);
    const partsWithCost = Array.isArray(t.spareParts)
      ? t.spareParts.filter(p => Number(p.cost) > 0).map(p => `${p.name || p.itemName || '-'} (${p.cost} ج)`).join(' | ')
      : (t.sparePartsWithCost || '-');
    const partsWithoutCost = Array.isArray(t.spareParts)
      ? t.spareParts.filter(p => !Number(p.cost)).map(p => p.name || p.itemName || '-').join(' | ')
      : (t.sparePartsWithoutCost || '-');
    return {
      'رقم التذكرة': t.ticketNumber || t.id,
      'اسم العميل': t.customerName || '-',
      'الهاتف': t.customerPhone || '-',
      'هاتف إضافي': t.secondPhone || '-',
      'أرضي': t.landline || '-',
      'البريد الإلكتروني': t.customerEmail || '-',
      'المحافظة': t.governorate || '-',
      'المدينة': t.city || '-',
      'العنوان': t.customerAddress || '-',
      'الجهاز': t.device || t.deviceType || '-',
      'الموديل': t.deviceModel || '-',
      'السيريال': t.deviceSerial || '-',
      'كود المنتج': t.productCode || '-',
      'كود العطل الرئيسي': t.mainFaultCode || '-',
      'وصف العطل الرئيسي': t.mainFaultDescription || '-',
      'كود العطل الفرعي': t.subFaultCode || '-',
      'وصف العطل الفرعي': t.subFaultDescription || '-',
      // 🆕 أكواد الأعطال الإضافية (لو التذكرة فيها أكتر من عطل واحد)
      'أكواد أعطال إضافية': (t.additionalFaults || []).map(f => `${f.mainFaultCode}-${f.subFaultCode}`).join(' | ') || '-',
      'وصف المشكلة': t.issue || '-',
      'الحالة': TICKET_STATUSES.find(s => s.value === t.status)?.label || t.status,
      'الأولوية': t.priority === 'high' ? 'عالية' : t.priority === 'medium' ? 'متوسطة' : t.priority === 'low' ? 'منخفضة' : (t.priority || '-'),
      'نوع التذكرة': t.ticketType || '-',
      'المصدر': t.source || '-',
      'أقرب فرع': t.nearestBranch || '-',
      'حالة الضمان': t.warrantyStatus || '-',
      'فترة الضمان': WARRANTY_PERIODS?.find?.(w => w.value === t.warrantyPeriod)?.label || t.warrantyPeriod || '-',
      'الفني المسؤول': t.assignedTechnician || '-',
      'مركز الصيانة': t.assignedMaintenanceCenter || '-',
      'الكول سنتر': t.assignedCallCenter || '-',
      'التكلفة التقديرية': t.estimatedCost || 0,
      'المدة التقديرية': t.estimatedDuration || '-',
      'قطع غيار بتكلفة': partsWithCost || '-',
      'قطع غيار بدون تكلفة': partsWithoutCost || '-',
      'تاريخ الفاتورة': t.invoiceDate || '-',
      'تاريخ انتهاء الصيانة': t.maintenanceEndDate || '-',
      'وقت انتهاء الصيانة': t.maintenanceEndTime || '-',
      'تاريخ التسليم': t.deliveryDate || '-',
      'وقت التسليم': t.deliveryTime || '-',
      'تاريخ الإنشاء': formatDate(t.createdAt),
      'آخر تحديث': formatDate(t.updatedAt),
      'حالة SLA': sla ? (sla.level === 'overdue' ? 'متأخرة' : sla.level === 'due_soon' ? 'قريبة من الموعد' : sla.level === 'completed' ? 'منتهية' : 'في الموعد') : '-',
      'الوقت المستهدف (ساعة)': sla?.targetHours ?? '-',
      'تقييم: سهولة الوصول': t.followUp?.accessibility || '-',
      'تقييم: وقت الصيانة': t.followUp?.maintenanceTime || '-',
      'تقييم: التعامل بالمركز': t.followUp?.centerDealing || '-',
      'تقييم: إجراءات التسليم': t.followUp?.deliveryProcedures || '-',
      'الشراء مرة أخرى': t.followUp?.repurchase === 'yes' ? 'نعم' : t.followUp?.repurchase === 'no' ? 'لا' : '-',
      'ملاحظات المتابعة': t.followUpNotes || '-',
      'الوسوم': Array.isArray(t.tags) ? t.tags.join(', ') : (t.tags || '-'),
      'ملاحظات': t.notes || '-'
    };
  };

  const handleExportAllFilteredTickets = async () => {
    setExportingTickets(true);
    try {
      const canViewAllTickets = appUser.role === 'admin' || appUser.permissions?.viewAllTickets === true;
      const ticketQueryTokens = buildQueryTokens(debouncedSearch);

      let allFetched = [];
      let cursor = null;
      const BATCH_SIZE = 300;
      const MAX_BATCHES = 30; // سقف أمان (٩٠٠٠ تذكرة) عشان متعلقش المتصفح لو البيانات ضخمة جدًا

      for (let i = 0; i < MAX_BATCHES; i++) {
        let constraints = [orderBy('updatedAt', 'desc')];
        if (!canViewAllTickets && !DB_IS_TURSO) { // على Turso السيرفر بيحدد المسموح
          constraints.push(where('assignedCenter', '==', appUser.assignedWarehouseId || 'main'));
        }
        if (filterStatus !== 'all') constraints.push(where('status', '==', filterStatus));
        if (filterPriority !== 'all') constraints.push(where('priority', '==', filterPriority));
        if (ticketQueryTokens.length > 0) {
          constraints.push(where('searchTokens', 'array-contains-any', ticketQueryTokens));
        }
        if (cursor) constraints.push(startAfter(cursor));
        constraints.push(limit(BATCH_SIZE));

        const snap = await getDocs(query(collection(db, 'tickets'), ...constraints));
        const batch = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        allFetched = [...allFetched, ...batch];
        cursor = snap.docs[snap.docs.length - 1] || null;
        if (snap.docs.length < BATCH_SIZE) break;
      }

      // نفس فلاتر البحث والفلاتر المحلية المطبّقة في الجدول بالظبط
      let filtered = allFetched;
      if (ticketQueryTokens.length > 0) {
        filtered = filtered.filter(t => {
          const haystack = (t.searchTokens && t.searchTokens.length > 0)
            ? t.searchTokens.join(' ')
            : normalizeSearch(`${t.customerName || ''} ${t.customerPhone || ''} ${t.ticketNumber || ''} ${t.assignedTechnician || ''} ${t.assignedMaintenanceCenter || ''} ${t.device || ''} ${t.deviceSerial || ''} ${t.deviceModel || ''} ${t.productCode || ''} ${t.issue || ''} ${t.notes || ''}`);
          return ticketQueryTokens.every(tok => haystack.includes(tok));
        });
      }
      if (filterWarranty !== 'all') filtered = filtered.filter(t => t.warrantyStatus === filterWarranty);
      if (filterTicketType !== 'all') filtered = filtered.filter(t => t.ticketType === filterTicketType);
      if (filterSource !== 'all') filtered = filtered.filter(t => t.source === filterSource);
      if (filterBranch !== 'all') filtered = filtered.filter(t => t.nearestBranch === filterBranch);
      if (filterTechnician !== 'all') filtered = filtered.filter(t => t.assignedTechnician === filterTechnician);
      if (filterMaintenanceCenter !== 'all') filtered = filtered.filter(t => t.assignedMaintenanceCenter === filterMaintenanceCenter);
      if (showOverdueOnly) {
        filtered = filtered.filter(t => getTicketSLAInfo(t, systemSettings?.ticketSLA)?.level === 'overdue');
      }
      if (dateRange.from) {
        const fromDate = new Date(dateRange.from); fromDate.setHours(0, 0, 0, 0);
        filtered = filtered.filter(t => (t.createdAt?.toDate?.() || new Date(t.createdAt)) >= fromDate);
      }
      if (dateRange.to) {
        const toDate = new Date(dateRange.to); toDate.setHours(23, 59, 59, 999);
        filtered = filtered.filter(t => (t.createdAt?.toDate?.() || new Date(t.createdAt)) <= toDate);
      }

      if (filtered.length === 0) {
        showError("مفيش تذاكر مطابقة للفلاتر الحالية للتصدير");
      } else {
        const exportData = filtered.map(buildTicketExportRow);
        if (exportToExcel(exportData, `Tickets_Detailed_${new Date().toISOString().split('T')[0]}`, 'تذاكر الصيانة')) {
          showSuccess(`تم تصدير التقرير التفصيلي (${exportData.length} تذكرة)`);
        } else {
          showError("حصلت مشكلة في التصدير");
        }
      }
    } catch (e) {
      console.error("Export all tickets error:", e);
      showError("حصلت مشكلة في جلب وتصدير كل التذاكر: " + e.message);
    }
    setExportingTickets(false);
  };

  // ========== التعليقات ==========
  const addComment = async () => {
    if (!newComment.trim() || !fullTicketView) return;
    
    const comment = {
      id: Date.now().toString(),
      text: newComment,
      createdAt: new Date().toISOString(),
      createdBy: appUser.name,
      createdById: appUser.id
    };
    
    const updated = [...ticketComments, comment];
    setTicketComments(updated);
    setNewComment('');
    
    try {
      await updateDoc(doc(db, 'tickets', fullTicketView.id), { 
        comments: updated, 
        updatedAt: serverTimestamp() 
      });
      showSuccess("تم إضافة التعليق");
    } catch(e) { 
      console.error(e); 
      showError("فشل إضافة التعليق"); 
    }
  };

  const editComment = async (commentId) => {
    if (!editingCommentText.trim() || !fullTicketView) return;
    
    const updated = ticketComments.map(c => 
      c.id === commentId ? { ...c, text: editingCommentText, editedAt: new Date().toISOString() } : c
    );
    
    setTicketComments(updated);
    setEditingCommentId(null);
    setEditingCommentText('');
    
    try {
      await updateDoc(doc(db, 'tickets', fullTicketView.id), { 
        comments: updated, 
        updatedAt: serverTimestamp() 
      });
      showSuccess("تم تعديل التعليق");
    } catch(e) { 
      console.error(e); 
      showError("فشل تعديل التعليق");
    }
  };

  const deleteComment = async (commentId) => {
    // ↩️ بيتمسح على طول ومعاه «تراجع»
    const before = ticketComments;
    const updated = ticketComments.filter(c => c.id !== commentId);
    setTicketComments(updated);
    
    try {
      await updateDoc(doc(db, 'tickets', fullTicketView.id), { 
        comments: updated, 
        updatedAt: serverTimestamp() 
      });
      showUndo('التعليق اتمسح', async () => {
        setTicketComments(before);
        await updateDoc(doc(db, 'tickets', fullTicketView.id), { comments: before, updatedAt: serverTimestamp() });
      });
    } catch(e) { 
      console.error(e); 
      showError("فشل حذف التعليق");
    }
  };

  return { buildTicketExportRow, handleExportAllFilteredTickets, addComment, editComment, deleteComment };
}
