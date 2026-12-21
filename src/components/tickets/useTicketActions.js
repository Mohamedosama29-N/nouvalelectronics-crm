import { requirePerm, hasPerm } from '../../utils/permissions';
import { doc, getDoc, updateDoc, serverTimestamp, runTransaction, writeBatch, increment } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { TICKET_TERMINAL_STATUSES, TICKET_STATUSES } from '../../constants/tickets';
import { showError, showConfirm, showSuccess, showInfo } from '../../utils/alerts';
import { getPartsSourceName, getPartsSourceWarehouse } from '../../utils/branch';
import { refreshTrackingIfAny } from '../../utils/ticketTracking';
import { sendWebhookNotification } from '../../utils/communications';
import { ensureRatingDoc } from '../../utils/ticketRating';
import { mustRequestParts, createPartsRequest, cancelOpenPartsRequests } from '../../utils/partsRequest';
import { addPartToTicket, removePartFromTicket } from '../../utils/ticketParts';
import { ticketDue } from '../../utils/ticketTotals';
import { notify } from '../../utils/notifications';

// إجراءات التذكرة: الحالة، القطع، الدفع، التعيين، التقييم، الحذف
// (اتنقلت من EnhancedTicketManager.jsx زي ما هي — الحالة والدوال التانية بتيجي من الشاشة في ctx)
export function useTicketActions(ctx) {
  const {
    SIGNATURE_STATUSES, appUser, assignData, bulkDeleteConfirm, callCenters, currentTicketsPage, editingTicket, fullTicketView, loadTickets, onGenerateInvoice, reminderAtInput, reminderNoteInput, selectedItems, setAssignData, setBulkDeleteConfirm, setEditingTicket, setFullTicketView, setGlobalLoading, setLastDoc, setSelectedItems, setSelectedTicket, setShowAssignModal, setShowBulkDeleteModal, setSignatureFor, setTickets, systemSettings, tickets, warehouseMap,
  } = ctx;

  const handleUpdateStatus = async (ticketId, newStatus) => {
    if (!requirePerm(appUser, 'changeTicketStatus')) return;
    const t = tickets.find(x => x.id === ticketId) || (fullTicketView?.id === ticketId ? fullTicketView : null);
    if (SIGNATURE_STATUSES.includes(newStatus) && !t?.deliverySignature) {
      setSignatureFor({ ticketId, newStatus });
      return;
    }
    return applyStatusChange(ticketId, newStatus);
  };

  const trackingOpts = (t) => ({
    centerName: warehouseMap?.[t?.assignedCenter] || '',
    company: systemSettings?.storeName || '',
    companyPhone: systemSettings?.storePhone || systemSettings?.companyPhone || '',
  });

  const makeRatingToken = () => {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join('');
  };

  const applyStatusChange = async (ticketId, newStatus, extra = {}) => {
    setGlobalLoading(true);
    
    try {
      const ticketRef = doc(db, 'tickets', ticketId);
      const snap = await getDoc(ticketRef);
      const current = snap.data();
      if (!current) throw new Error('التذكرة مش موجودة');
      // 🛠️ نفس الحالة تاني كانت بتتسجل في السجل ويتبعت للعميل إشعار "اتغيرت" على الفاضي
      if (current.status === newStatus && !Object.keys(extra).length) { setGlobalLoading(false); return; }
      // 🛠️ التذكرة المقفولة كان ممنوع تعديلها من شاشة التعديل بس — من تغيير الحالة كانت بتتفتح عادي
      if (TICKET_TERMINAL_STATUSES.includes(current.status) && !hasPerm(appUser, 'editClosedTickets')) {
        showError('التذكرة دي مقفولة، ومش مسموح لك تغيّر حالتها.');
        setGlobalLoading(false);
        return;
      }
      // 📦 التذكرة متوقفة على قطع غيار من المخزن الرئيسي → تنبيه قبل ما تتحرك لقدام
      if (current.partsHold?.status === 'waiting') {
        setGlobalLoading(false);
        const go = await showConfirm('التذكرة متوقفة على قطع الغيار', `لسه مستنيين ${getPartsSourceName()} يوافق على طلب القطع. تغيّر الحالة برضه؟`);
        if (!go) return;
        setGlobalLoading(true);
      }
      
      const statusHistory = [...(current.statusHistory || []), {
        status: newStatus,
        timestamp: new Date().toISOString(),
        by: appUser.name
      }];
      
      const history = [...(current.history || []), {
        action: `تغيير الحالة من "${TICKET_STATUSES.find(s => s.value === current.status)?.label || current.status || '-'}" إلى "${TICKET_STATUSES.find(s => s.value === newStatus)?.label || newStatus}"`,
        timestamp: new Date().toISOString(),
        by: appUser.name
      }];
      
      // 🆕 أول ما التذكرة توصل لحالة نهائية، بنجهّز توكن رابط تقييم العميل
      const ratingExtra = TICKET_TERMINAL_STATUSES.includes(newStatus) && !current.ratingToken ? { ratingToken: makeRatingToken() } : {};
      const extraFields = { ...extra, ...ratingExtra };
      await updateDoc(ticketRef, {
        status: newStatus,
        updatedAt: serverTimestamp(),
        statusHistory,
        history,
        ...extraFields
      });
      
      showSuccess("تم تحديث حالة التذكرة");
      // 🔗 تحديث صفحة "تابع تذكرتك" لو التذكرة ليها رابط
      refreshTrackingIfAny({ ...current, status: newStatus, statusHistory, ...extraFields }, trackingOpts(current));

      // ✨ ميزة جديدة: إشعار تلقائي للعميل عند تغيير حالة تذكرته (عبر Webhook
      // مربوط بخدمة زي Zapier/Make بتحوّل الإشعار لرسالة SMS أو واتساب)
      const notifConfig = systemSettings?.ticketNotifications;
      if (notifConfig?.enabled && notifConfig?.webhookUrl && current.customerPhone) {
        sendWebhookNotification(notifConfig.webhookUrl, {
          type: 'ticket_status_changed',
          ticketNumber: current.ticketNumber,
          customerName: current.customerName,
          customerPhone: current.customerPhone,
          oldStatus: TICKET_STATUSES.find(s => s.value === current.status)?.label || current.status,
          newStatus: TICKET_STATUSES.find(s => s.value === newStatus)?.label || newStatus,
          device: current.device || '',
          timestamp: new Date().toISOString()
        });
      }

      if (fullTicketView?.id === ticketId) {
        setFullTicketView({ ...fullTicketView, status: newStatus, statusHistory, history, ...extraFields });
      }
      
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, status: newStatus, ...extraFields } : t));
    } catch(e) {
      showError("فشل تحديث الحالة: " + e.message);
    }
    
    setGlobalLoading(false);
  };

  const confirmSignature = (ticketId, newStatus, signature, receiverName) => {
    setSignatureFor(null);
    return applyStatusChange(ticketId, newStatus, signature ? {
      deliverySignature: signature,
      deliveredToName: receiverName || '',
      deliveredAt: new Date().toISOString(),
      deliverySignedBy: appUser.name
    } : {});
  };

  // ========== تذكيرات المتابعة ==========
  const patchTicket = async (ticketId, fields, historyAction) => {
    const ticketRef = doc(db, 'tickets', ticketId);
    const snap = await getDoc(ticketRef);
    const history = [...(snap.data()?.history || []), { action: historyAction, timestamp: new Date().toISOString(), by: appUser.name }];
    await updateDoc(ticketRef, { ...fields, history, updatedAt: serverTimestamp() });
    setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, ...fields } : t));
    setFullTicketView(prev => prev && prev.id === ticketId ? { ...prev, ...fields } : prev);
  };

  const saveReminder = async () => {
    if (!fullTicketView || !reminderAtInput) return showError('حدد ميعاد التذكير');
    try {
      await patchTicket(fullTicketView.id, { reminderAt: reminderAtInput, reminderNote: reminderNoteInput.trim(), reminderDone: false },
        `تحديد تذكير متابعة في ${new Date(reminderAtInput).toLocaleString('ar-EG-u-nu-latn')}${reminderNoteInput.trim() ? ` - ${reminderNoteInput.trim()}` : ''}`);
      showSuccess('تم حفظ التذكير');
    } catch (e) { showError('فشل حفظ التذكير: ' + e.message); }
  };

  const completeReminder = async (ticketId) => {
    try {
      await patchTicket(ticketId, { reminderDone: true }, 'تم تنفيذ تذكير المتابعة');
      showSuccess('تم تسجيل المتابعة');
    } catch (e) { showError('فشل التحديث: ' + e.message); }
  };

  // ========== رابط تقييم العميل ==========
  const getRatingLink = async (ticket) => {
    let token = ticket.ratingToken;
    if (!token) {
      token = makeRatingToken();
      await patchTicket(ticket.id, { ratingToken: token }, 'إنشاء رابط تقييم العميل');
    }
    // ⭐ المستند العام اللي العميل بيقيّم عليه (مجاني، من غير Cloud Functions)
    await ensureRatingDoc(ticket, token, { company: systemSettings?.storeName || '' });
    return `${window.location.origin}/?rate=${ticket.id}&k=${token}`;
  };

  const copyRatingLink = async (ticket) => {
    try {
      const link = await getRatingLink(ticket);
      await navigator.clipboard.writeText(link);
      showSuccess('تم نسخ رابط التقييم');
    } catch (e) { showError('تعذر إنشاء الرابط: ' + e.message); }
  };

  const sendRatingWhatsApp = async (ticket) => {
    try {
      const link = await getRatingLink(ticket);
      let phone = String(ticket.customerPhone || '').replace(/\D/g, '');
      if (!phone) return showError('مفيش رقم هاتف للعميل');
      if (phone.startsWith('0')) phone = '20' + phone.slice(1);
      const text = `أهلاً ${ticket.customerName || ''}، شكرًا لتعاملك مع Nouval. يهمنا رأيك في خدمة الصيانة (تذكرة ${ticket.ticketNumber}):\n${link}`;
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    } catch (e) { showError('تعذر إنشاء الرابط: ' + e.message); }
  };

  // ========== إضافة قطعة غيار ==========
  // 🔗 القطعة المربوطة بالمخزون بتتخصم من المخزن فورًا (utils/ticketParts)، وبترجع لو اتشالت
  const syncTicketViews = (ticketId, t) => {
    const patch = { spareParts: t.spareParts, totalCost: t.totalCost, remaining: t.remaining, history: t.history, ...(t.grandTotal !== undefined ? { grandTotal: t.grandTotal, taxAmount: t.taxAmount, feesTotal: t.feesTotal } : {}) };
    if (fullTicketView?.id === ticketId) setFullTicketView({ ...fullTicketView, ...patch });
    setSelectedTicket(prev => prev?.id === ticketId ? { ...prev, ...patch } : prev);
    setEditingTicket(prev => prev?.id === ticketId ? { ...prev, ...patch } : prev);
  };

  const handleAddSparePart = async (ticketId, part, opts = {}) => {
    if (!requirePerm(appUser, 'addSpareParts')) return false;
    // 📦 الموظف «مالوش مخزن»: القطعة بتتطلب من المخزن الرئيسي والتذكرة تتعلّق لحد الموافقة
    if (mustRequestParts(appUser) && part?.id && !String(part.id).startsWith('manual-')) {
      const t = tickets.find((x) => x.id === ticketId) || (fullTicketView?.id === ticketId ? fullTicketView : null) || editingTicket;
      const ok = opts.skipConfirm || await showConfirm('طلب قطعة غيار',
        `مالكش مخزن، فـ«${part.name}» هتتطلب من ${getPartsSourceName()}.\nالتذكرة هتبان «متوقفة على قطع الغيار» لحد ما المخزن يوافق، وبعدها القطعة تتضاف عليها لوحدها.\n\nأبعت الطلب؟`);
      if (!ok) return false;
      setGlobalLoading(true);
      try {
        await createPartsRequest({ user: appUser, purpose: 'ticket', ticketId, ticketNumber: t?.ticketNumber || '', parts: [{ inventoryId: part.id, serialNumber: part.serialNumber, itemName: part.name, price: part.price, requestedQty: part.quantity || 1, fromWarehouseId: part.warehouseId || 'main' }] });
        const hold = { status: 'waiting' };
        if (fullTicketView?.id === ticketId) setFullTicketView((prev) => (prev ? { ...prev, partsHold: { ...(prev.partsHold || {}), ...hold } } : prev));
        showSuccess(`اتبعت طلب القطعة لـ${getPartsSourceName()} — هتظهر في التذكرة «مستنية موافقة المخزن»`);
      } catch (e) {
        showError('فشل طلب القطعة: ' + e.message);
      }
      setGlobalLoading(false);
      return false;
    }
    setGlobalLoading(true);
    let added = false;
    try {
      const res = await addPartToTicket(ticketId, part, { by: appUser.name, skipIfExists: !!opts.skipIfExists });
      if (res.added) {
        added = true;
        showSuccess(res.deducted ? 'اتضافت القطعة واتخصمت من المخزن' : 'اتضافت القطعة (من غير ربط بالمخزون)');
        syncTicketViews(ticketId, res.ticket);
      }
    } catch (e) {
      if (e.code === 'insufficient-stock' && part?.serialNumber) {
        // 🆕 القطعة مش كفاية في مخزنك: بدل رسالة «اطلبها» وخلاص، نعرض نطلبها على طول من مخزن الطلبات
        setGlobalLoading(false);
        const ok = await showConfirm('القطعة مش متاحة في مخزنك', `${e.message.split('.')[0]}.\n\nتطلبها من ${getPartsSourceName()}؟ هتظهر في التذكرة «مستنية موافقة المخزن» لحد ما يوافق.`);
        if (!ok) return false;
        setGlobalLoading(true);
        try {
          const t = tickets.find((x) => x.id === ticketId) || (fullTicketView?.id === ticketId ? fullTicketView : null);
          await createPartsRequest({ user: appUser, purpose: 'ticket', ticketId, ticketNumber: t?.ticketNumber || '', parts: [{ inventoryId: '', serialNumber: part.serialNumber, itemName: part.name, price: part.price, requestedQty: part.quantity || 1, fromWarehouseId: getPartsSourceWarehouse() }] });
          if (fullTicketView?.id === ticketId) setFullTicketView((prev) => (prev ? { ...prev, partsHold: { ...(prev.partsHold || {}), status: 'waiting' } } : prev));
          showSuccess(`اتبعت طلب القطعة لـ${getPartsSourceName()}`);
        } catch (e2) { showError('فشل طلب القطعة: ' + e2.message); }
      } else {
        showError(e.code === 'insufficient-stock' ? e.message : 'فشل إضافة قطعة الغيار: ' + e.message);
      }
    }
    setGlobalLoading(false);
    return added;
  };

  // حذف قطعة غيار من التذكرة (ولو كانت اتخصمت من المخزن بترجع له)
  const handleRemoveSparePart = async (ticketId, partId) => {
    setGlobalLoading(true);
    try {
      const res = await removePartFromTicket(ticketId, partId, { by: appUser.name });
      if (res.removed) {
        showSuccess(res.returned ? 'اتشالت القطعة ورجعت للمخزن' : 'تم حذف قطعة الغيار');
        syncTicketViews(ticketId, res.ticket);
      }
    } catch (e) {
      showError("فشل حذف قطعة الغيار: " + e.message);
    }
    setGlobalLoading(false);
  };

  // ========== إضافة دفعة ==========
  const handleAddPayment = async (ticketId, amount, method = 'cash') => {
    const amt = Math.round((Number(amount) || 0) * 100) / 100;
    if (amt <= 0) { showError('مبلغ غير صحيح'); return; }
    setGlobalLoading(true);
    try {
      // 🛠️ كانت قراءة ثم كتابة من غير ترانزاكشن: دفعتين في نفس اللحظة (من جهازين) واحدة تضيع.
      // وكمان الدفعة مكانتش بتتسجل في paymentHistory فمش بتدخل كاش الوردية، ومفيش أي منع للدفع الزيادة.
      const ticketRef = doc(db, 'tickets', ticketId);
      const entry = { amount: amt, method, date: new Date().toISOString(), by: appUser.name || appUser.email || '' };
      const result = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ticketRef);
        if (!snap.exists()) throw new Error('التذكرة مش موجودة');
        const current = snap.data();
        // 🧾 المطلوب = الإجمالي للعميل (قطع + فك وتركيب + ضريبة)، مش قطع الغيار بس
        const cost = ticketDue(current);
        const totalPaid = Math.round(((Number(current.totalPaid) || 0) + amt) * 100) / 100;
        if (cost > 0 && totalPaid - cost > 0.01) {
          const e = /** @type {Error & { code?: string }} */ (new Error(`المبلغ أكبر من المتبقي (${Math.max(0, cost - (Number(current.totalPaid) || 0)).toLocaleString('en-US')} ج)`));
          e.code = 'overpay';
          throw e;
        }
        const remaining = Math.max(0, cost - totalPaid);
        const history = [...(current.history || []), { action: `إضافة دفعة: ${amt} ج`, timestamp: entry.date, by: entry.by }];
        const paymentHistory = [...(current.paymentHistory || []), entry];
        tx.update(ticketRef, { totalPaid, remaining, history, paymentHistory, lastPaymentAt: serverTimestamp(), updatedAt: serverTimestamp() });
        return { totalPaid, remaining, history, paymentHistory };
      });
      showSuccess('تم إضافة الدفعة');
      if (fullTicketView?.id === ticketId) setFullTicketView((prev) => ({ ...prev, ...result }));
      setSelectedTicket((prev) => (prev?.id === ticketId ? { ...prev, ...result } : prev));
    } catch (e) {
      showError(e.code === 'overpay' ? e.message : 'فشل إضافة الدفعة: ' + e.message);
    }
    setGlobalLoading(false);
  };

  // ========== تعيين المسؤولين ==========
  const handleAssign = async (ticketId) => {
    if (assignData.technician && !requirePerm(appUser, 'assignTechnician')) return;
    if (assignData.center && !requirePerm(appUser, 'assignMaintenanceCenter')) return;
    if (assignData.callCenter && !requirePerm(appUser, 'assignCallCenter')) return;
    setGlobalLoading(true);
    
    try {
      const ticketRef = doc(db, 'tickets', ticketId);
      const snap = await getDoc(ticketRef);
      const currentHistory = snap.data().history || [];
      const history = [];
      const updates = {};

      if (assignData.technician) {
        updates.assignedTechnician = assignData.technician;
        history.push({
          action: `تعيين الفني: ${assignData.technician}`,
          timestamp: new Date().toISOString(),
          by: appUser.name
        });
      }
      
      if (assignData.center) {
        updates.assignedMaintenanceCenter = assignData.center;
        history.push({
          action: `تعيين مركز صيانة: ${assignData.center}`,
          timestamp: new Date().toISOString(),
          by: appUser.name
        });
      }
      
      if (assignData.callCenter) {
        const selectedCall = callCenters.find(c => c.id === assignData.callCenter);
        updates.assignedCallCenter = selectedCall ? selectedCall.name : assignData.callCenter;
        history.push({
          action: `تعيين كول سنتر: ${updates.assignedCallCenter}`,
          timestamp: new Date().toISOString(),
          by: appUser.name
        });
      }

      // 🔔 إشعار بالتعيين
      const tNo = snap.data().ticketNumber || '';
      if (updates.assignedTechnician) notify({ toName: updates.assignedTechnician, title: `اتعيّنتلك تذكرة ${tNo}`, body: [snap.data().device, snap.data().deviceModel].filter(Boolean).join(' '), view: 'my_tickets', from: appUser.name });
      if (updates.assignedMaintenanceCenter) notify({ toCenter: updates.assignedMaintenanceCenter, title: `تذكرة ${tNo} اتحوّلت لمركزكم`, view: 'center_portal', from: appUser.name });

      await updateDoc(ticketRef, {
        ...updates,
        updatedAt: serverTimestamp(),
        history: [...currentHistory, ...history]
      });
      
      showSuccess("تم تعيين المسؤولين");
      setShowAssignModal(false);
      setAssignData({ technician: '', center: '', callCenter: '' });

      if (fullTicketView?.id === ticketId) {
        setFullTicketView({ ...fullTicketView, ...updates, history: [...(fullTicketView.history || []), ...history] });
      }
      
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, ...updates } : t));
    } catch(e) {
      showError("فشل تعيين المسؤولين: " + e.message);
    }
    
    setGlobalLoading(false);
  };

  // ========== إنشاء فاتورة ==========
  const handleGenerateInvoice = (ticket) => {
    if (onGenerateInvoice) {
      onGenerateInvoice({
        ...ticket,
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        customerName: ticket.customerName,
        customerPhone: ticket.customerPhone,
        // 🛠️ FIX: كان بيسقط id/serialNumber هنا، يعني حتى لو القطعة كانت
        // مرتبطة بصنف حقيقي في المخزون، الوصلة كانت بتتقطع قبل ما توصل
        // نقطة البيع، فمستحيل كان يتحدد إنها فعلاً من المخزون ولا مضافة يدويًا.
        items: ticket.spareParts?.map(p => ({ id: p.id, serialNumber: p.serialNumber, name: p.name, price: p.price, quantity: p.quantity, stockDeducted: !!p.stockDeducted, ...(p.warrantyMonths !== undefined ? { warrantyMonths: p.warrantyMonths } : {}), ...(p.cost !== undefined ? { cost: p.cost } : {}) })) || [],
        totalCost: ticket.totalCost || 0,
        grandTotal: ticketDue(ticket)
      });
    } else {
      showInfo("سيتم إضافة وظيفة إنشاء الفاتورة قريباً");
    }
  };

  // ========== حذف مجمع ==========
  const handleBulkDelete = async () => {
    if (selectedItems.size === 0) {
      showError("لم يتم تحديد أي تذاكر");
      return;
    }
    
    if (bulkDeleteConfirm !== 'حذف') {
      showError("اكتب 'حذف' للتأكيد");
      return;
    }

    const confirmed = await showConfirm('تأكيد الحذف', `متأكد إنك عايز تمسح ${selectedItems.size} تذكرة بشكل نهائي؟`);
    if (!confirmed) return;

    setGlobalLoading(true);
    
    try {
      const items = Array.from(selectedItems);
      // 🛠️ قطع الغيار اللي اتخصمت من المخزن على التذاكر المحذوفة كانت بتضيع من المخزون —
      // دلوقتي بترجع لمخازنها في نفس الدفعة اللي بتمسح التذكرة
      let returnedParts = 0;
      for (let i = 0; i < items.length; i += 100) {
        const ids = items.slice(i, i + 100);
        const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, 'tickets', id))));
        const batch = writeBatch(db);
        const back = new Map();
        snaps.forEach((sn) => {
          if (!sn.exists()) return;
          (sn.data().spareParts || []).forEach((pt) => {
            if (pt.stockDeducted && pt.id && !String(pt.id).startsWith('manual-')) {
              back.set(pt.id, (back.get(pt.id) || 0) + (Number(pt.quantity) || 1));
            }
          });
        });
        back.forEach((q, invId) => { batch.update(doc(db, 'inventory', invId), { quantity: increment(q), updatedAt: serverTimestamp() }); returnedParts += q; });
        ids.forEach(id => batch.delete(doc(db, 'tickets', id)));
        await batch.commit();
      }
      // 🛠️ طلبات القطع المفتوحة للتذاكر المحذوفة كانت بتفضل معلّقة في التحويلات المخزنية
      let cancelledReqs = 0;
      try { cancelledReqs = await cancelOpenPartsRequests({ ticketIds: items, reason: 'التذكرة اتمسحت', user: appUser }); } catch (e) { console.error('cancel parts requests', e); }
      
      showSuccess(`تم حذف ${items.length} تذكرة${returnedParts ? ` ورجعت ${returnedParts} قطعة للمخزن` : ''}${cancelledReqs ? ` واتلغى ${cancelledReqs} طلب قطع غيار` : ''}`);
      setSelectedItems(new Set());
      setShowBulkDeleteModal(false);
      setBulkDeleteConfirm('');
      setLastDoc(null);
      loadTickets(currentTicketsPage);
    } catch(e) {
      showError("فشل الحذف: " + e.message);
    }
    
    setGlobalLoading(false);
  };

  return { handleUpdateStatus, trackingOpts, makeRatingToken, applyStatusChange, confirmSignature, patchTicket, saveReminder, completeReminder, getRatingLink, copyRatingLink, sendRatingWhatsApp, syncTicketViews, handleAddSparePart, handleRemoveSparePart, handleAddPayment, handleAssign, handleGenerateInvoice, handleBulkDelete };
}
