import { requirePerm, hasPerm } from '../../utils/permissions';
import { missingTicketFields } from '../../utils/ticketRequired';
import { showError, showInfo, showSuccess } from '../../utils/alerts';
import { normalizePhone, normalizeSearch, buildSearchTokens } from '../../utils/search';
import { query, collection, where, getDocs, addDoc, serverTimestamp, updateDoc, doc, increment, getDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { getNextTicketNumber } from '../../utils/ticketHelpers';
import { mustRequestParts, createPartsRequest } from '../../utils/partsRequest';
import { makeTrackToken, refreshTrackingIfAny } from '../../utils/ticketTracking';
import { getPartsSourceName } from '../../utils/branch';
import { deductTicketParts } from '../../utils/ticketParts';
import { notify } from '../../utils/notifications';
import { TICKET_TERMINAL_STATUSES, TICKET_STATUSES } from '../../constants/tickets';
import { ymdLocal } from '../../utils/localDate';
import { recordAudit } from '../../utils/audit';

// إنشاء وتعديل التذكرة
// (اتنقلت من EnhancedTicketManager.jsx زي ما هي — الحالة والدوال التانية بتيجي من الشاشة في ctx)
export function useTicketForms(ctx) {
  const {
    setTicketFormErrors, appUser, currentTicketsPage, editFormData, editingTicket, fullTicketView, initEditFaultSelection, loadTickets, makeRatingToken, newTicket, newTicketSpareParts, resetSelections, setEditFormData, setEditingTicket, setFullTicketView, setGlobalLoading, setLastDoc, setNewTicket, setNewTicketSpareParts, setSelectedTicket, setShowAddModal, setShowFullTicketModal, setShowHistoryModal, setTicketHistory, trackingOpts,
  } = ctx;

  // ========== إضافة تذكرة ==========
  // 🔐 صلاحيات التعيين: لو الموظف غيّر الفني/المركز/الكول سنتر من غير صلاحية → نوقف الحفظ
  const assignPermsOk = (next, prev = {}) => {
    const checks = [
      ['assignedTechnician', 'assignTechnician'],
      ['assignedMaintenanceCenter', 'assignMaintenanceCenter'],
      ['assignedCallCenter', 'assignCallCenter'],
    ];
    for (const [field, key] of checks) {
      if ((next[field] || '') !== (prev[field] || '') && !requirePerm(appUser, key)) return false;
    }
    return true;
  };

  const handleAddTicket = async (e) => {
    e.preventDefault();
    if (!requirePerm(appUser, 'addTicket')) return;
    if (!assignPermsOk(newTicket)) return;
    
    // ✅ الخانات الإجبارية (الاسم، الموبايل، مجموعة المنتج، الموديل، الجهاز، الضمان، المركز الأقرب، الحالة)
    const missing = missingTicketFields({ ...newTicket, assignedMaintenanceCenter: newTicket.assignedMaintenanceCenter || appUser?.maintenanceCenter || '' });
    if (missing.length) {
      setTicketFormErrors(missing.map((m) => m.key));
      showError(`كمّل الخانات دي الأول:\n${missing.map((m) => `• ${m.label}`).join('\n')}`);
      return;
    }
    setTicketFormErrors([]);

    setGlobalLoading(true);
    
    try {
      let customerId = newTicket.customerId;
      const normalizedTicketPhone = normalizePhone(newTicket.customerPhone);
      
      if (!customerId && normalizedTicketPhone) {
        const q = query(collection(db, "customers"), where("phone", "==", normalizedTicketPhone));
        const snap = await getDocs(q);
        
        if (!snap.empty) {
          customerId = snap.docs[0].id;
        } else {
          const newCustomerRef = await addDoc(collection(db, "customers"), {
            name: newTicket.customerName,
            phone: normalizedTicketPhone,
            secondPhone: normalizePhone(newTicket.secondPhone) || '',
            landline: newTicket.landline || '',
            email: newTicket.customerEmail || "",
            address: newTicket.customerAddress || '',
            governorate: newTicket.governorate || '',
            city: newTicket.city || '',
            createdAt: serverTimestamp(),
            searchKey: normalizeSearch(`${newTicket.customerName} ${normalizedTicketPhone}`),
            searchTokens: buildSearchTokens(newTicket.customerName, normalizedTicketPhone),
            ticketsCount: 0
          });
          customerId = newCustomerRef.id;
        }
      }

      const fullIssue = newTicket.issue || 
        (newTicket.subFaultCode ? `${newTicket.subFaultCode} - ${newTicket.subFaultDescription}` : '');

      const generatedTicketNumber = await getNextTicketNumber();

      // 📦 الموظف «مالوش مخزن»: قطع المخزون مش بتتسحب — بتتطلب من المخزن الرئيسي بعد ما التذكرة تتحفظ
      const requestOnly = mustRequestParts(appUser);
      const requestedParts = requestOnly ? newTicketSpareParts.filter((p) => p.id && !String(p.id).startsWith('manual-')) : [];
      const directParts = requestOnly ? newTicketSpareParts.filter((p) => !requestedParts.includes(p)) : newTicketSpareParts;
      const ticketData = {
        ...newTicket,
        // 🛠️ الرقم الموحّد (نفس اللي في سجل العميل) عشان التذكرة تظهر في ملفه وفي بحث الكول سنتر
        customerPhone: normalizedTicketPhone || newTicket.customerPhone,
        customerId,
        issue: fullIssue,
        ticketNumber: generatedTicketNumber,
        // 🛠️ FIX: البحث كان بيغطي بس اسم العميل/الهاتف/رقم التذكرة/الفني/
        // المركز/الجهاز/السيريال. أي بحث بكود المنتج أو الموديل أو وصف
        // العطل أو الملاحظات كان مش بيلاقي حاجة رغم إنها موجودة فعليًا.
        searchTokens: buildSearchTokens(
          newTicket.customerName, newTicket.customerPhone, generatedTicketNumber,
          newTicket.assignedTechnician, newTicket.assignedMaintenanceCenter,
          newTicket.device, newTicket.deviceSerial, newTicket.deviceModel,
          newTicket.productCode, newTicket.mainFaultCode, newTicket.mainFaultDescription,
          newTicket.subFaultCode, newTicket.subFaultDescription, fullIssue, newTicket.notes
        ),
        assignedCenter: appUser?.assignedWarehouseId || "main",
        // 🛠️ موظف مركز صيانة بيعمل تذكرة: تتسجل على مركزه تلقائياً (من غيرها التذكرة كانت تتوه:
        // «بدون فرع» ومن غير مركز، فمحدش غيره يشوفها في بوابة المركز ولا تقارير المراكز)
        assignedMaintenanceCenter: newTicket.assignedMaintenanceCenter || appUser?.maintenanceCenter || '',
        // 🛠️ FIX: كانت مثبتة على مصفوفة فاضية دايمًا - يعني مستحيل تحدد
        // قطع غيار وانت بتنشئ التذكرة، لازم تستنى لحد ما تتحفظ وتفتحها تاني.
        spareParts: directParts.map((part) => { const clean = { ...part }; delete clean.autoLinkedFrom; delete clean.autoLinkedExtra; return clean; }),
        totalCost: directParts.reduce((sum, p) => sum + (Number(p.price) || 0) * (Number(p.quantity) || 1), 0),
        totalPaid: 0,
        // 🛠️ كانت 0 دايمًا حتى لو التذكرة عليها قطع غيار، فالمتبقي على العميل يبان صفر
        remaining: directParts.reduce((sum, p) => sum + (Number(p.price) || 0) * (Number(p.quantity) || 1), 0),
        comments: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: appUser.id,
        createdByName: appUser.name,
        statusHistory: [{ status: newTicket.status || 'created', timestamp: new Date().toISOString(), by: appUser.name }],
        history: [{ action: 'إنشاء تذكرة', timestamp: new Date().toISOString(), by: appUser.name }],
        // ✅ إضافة Follow up
  followUp: newTicket.followUp || {
    accessibility: 0,
    maintenanceTime: 0,
    centerDealing: 0,
    deliveryProcedures: 0,
    repurchase: ''
  },
  followUpNotes: newTicket.followUpNotes || '',
  followUpDate: '',
  followUpBy: ''
      };

      // 🔗 رابط "تابع تذكرتك" بيتعمل مع التذكرة على طول (عشان الإيصال)
      ticketData.trackToken = makeTrackToken();
      const docRef = await addDoc(collection(db, 'tickets'), ticketData);
      refreshTrackingIfAny(ticketData, trackingOpts(ticketData));
      // 📦 طلب القطع من المخزن الرئيسي (التذكرة بتتعلّم «متوقفة على قطع الغيار»)
      if (requestedParts.length) {
        try {
          await createPartsRequest({ user: appUser, purpose: 'ticket', ticketId: docRef.id, ticketNumber: generatedTicketNumber, parts: requestedParts.map((p) => ({ inventoryId: p.id, serialNumber: p.serialNumber, itemName: p.name, price: p.price, requestedQty: p.quantity, fromWarehouseId: p.warehouseId || 'main' })) });
          ticketData.partsHold = { status: 'waiting' };
          showInfo(`مالكش مخزن: اتبعت طلب بـ${requestedParts.length} قطعة لـ${getPartsSourceName()}، والتذكرة متوقفة على القطع لحد ما يوافق.`);
        } catch (e) { showError('التذكرة اتحفظت بس طلب القطع فشل: ' + e.message); }
      }
      // 🔗 قطع الغيار اللي اتختارت من المخزون مع التذكرة بتتخصم دلوقتي
      if ((ticketData.spareParts || []).some((p) => p.id)) {
        try {
          const { missing } = await deductTicketParts(docRef.id, { by: appUser.name });
          if (missing.length) showInfo(`القطع دي مش متاحة في المخزن واتسجلت على التذكرة من غير خصم: ${missing.join('، ')}`);
        } catch (e) { console.warn('deduct ticket parts', e); }
      }
      // 🔔 إشعار للفني/المركز المعيّن
      const devLabel = [ticketData.device, ticketData.deviceModel].filter(Boolean).join(' ');
      if (ticketData.assignedTechnician) notify({ toName: ticketData.assignedTechnician, title: `تذكرة جديدة ليك: ${generatedTicketNumber}`, body: `${devLabel} — ${String(ticketData.issue || '').slice(0, 80)}`, view: 'my_tickets', from: appUser.name });
      if (ticketData.assignedMaintenanceCenter) notify({ toCenter: ticketData.assignedMaintenanceCenter, title: `تذكرة جديدة للمركز: ${generatedTicketNumber}`, body: devLabel, view: 'center_portal', from: appUser.name });
      
      setFullTicketView({ id: docRef.id, ...ticketData });
      setShowFullTicketModal(true);

      if (customerId) {
        await updateDoc(doc(db, 'customers', customerId), {
          ticketsCount: increment(1),
          lastTicket: serverTimestamp()
        });
      }

      showSuccess("تم إنشاء التذكرة");
      setShowAddModal(false);
      resetNewTicket();
      setNewTicketSpareParts([]);
      resetSelections();
      setLastDoc(null);
      loadTickets(currentTicketsPage);
    } catch (error) {
      console.error(error);
      showError("حصل خطأ أثناء إنشاء التذكرة: " + error.message);
    }
    
    setGlobalLoading(false);
  };

  const resetNewTicket = () => {
    setNewTicket({
      customerId: '', customerName: '', customerPhone: '', secondPhone: '', landline: '',
      customerEmail: '', customerAddress: '', governorate: '', city: '',
      device: '', deviceType: '', deviceModel: '', deviceSerial: '',
      mainFaultCode: '', mainFaultDescription: '',
      subFaultCode: '', subFaultDescription: '',
      additionalFaults: [],
      productCode: '', issue: '',
      status: '', priority: 'medium',
      warrantyStatus: '', warrantyPeriod: '', ticketType: '', source: '', nearestBranch: '',
      assignedTechnician: '', assignedMaintenanceCenter: '', assignedCallCenter: '',
      estimatedCost: 0, estimatedDuration: '', notes: '', spareParts: [], tags: [],
      sparePartsWithCost: '', sparePartsWithoutCost: '',
      invoiceDate: '', deliveryDate: '', maintenanceEndDate: '',
      maintenanceEndTime: '',
      deliveryTime: ''
    });
  };

  // ========== عرض السجل ==========
  const handleViewHistory = (ticket) => {
    setSelectedTicket(ticket);
    setTicketHistory(ticket.history || []);
    setShowHistoryModal(true);
  };

  // ========== دوال التعديل ==========
  // 🆕 إغلاق فورم التعديل بيرجعك لنفس شاشة عرض التذكرة (مش للقايمة) -
  // fullTicketView أصلاً محتفظ ببيانات نفس التذكرة طول الوقت.
  const closeEditModal = () => {
    setEditingTicket(null);
    setShowFullTicketModal(true);
  };

  const openEditModal = (ticket) => {
    setEditingTicket(ticket);
    // 🛠️ FIX: فيه طريقتين لفتح التعديل - من داخل شاشة التذكرة، أو زرار
    // تعديل سريع في قايمة التذاكر مباشرة (من غير ما تفتح شاشة التذكرة
    // الأول). لازم fullTicketView و showFullTicketModal يتظبطوا هنا في
    // الحالتين - دلوقتي التعديل بيتعرض جوه نفس مودال شاشة التذكرة (مش
    // مودال منفصل)، فلو الشاشة دي مش متفتحة أصلًا مفيش حاجة هتظهر خالص.
    setFullTicketView(ticket);
    setShowFullTicketModal(true);
    initEditFaultSelection(ticket);
    setEditFormData({
      id: ticket.id,
      ticketNumber: ticket.ticketNumber || '',
      customerName: ticket.customerName || '',
      customerPhone: ticket.customerPhone || '',
      secondPhone: ticket.secondPhone || '',
      landline: ticket.landline || '',
      customerEmail: ticket.customerEmail || '',
      customerAddress: ticket.customerAddress || '',
      governorate: ticket.governorate || '',
      city: ticket.city || '',
      device: ticket.device || '',
      deviceType: ticket.deviceType || '',
      deviceModel: ticket.deviceModel || '',
      deviceSerial: ticket.deviceSerial || '',
      productCode: ticket.productCode || '',
      // 🆕 أكواد العطل - كانت مش موجودة خالص في نموذج التعديل قبل كده
      mainFaultCode: ticket.mainFaultCode || '',
      mainFaultDescription: ticket.mainFaultDescription || '',
      subFaultCode: ticket.subFaultCode || '',
      subFaultDescription: ticket.subFaultDescription || '',
      additionalFaults: ticket.additionalFaults || [],
      issue: ticket.issue || '',
      status: ticket.status || 'created',
      priority: ticket.priority || 'medium',
      warrantyStatus: ticket.warrantyStatus || '',
      warrantyPeriod: ticket.warrantyPeriod || '',
      ticketType: ticket.ticketType || '',
      source: ticket.source || '',
      nearestBranch: ticket.nearestBranch || '',
      assignedTechnician: ticket.assignedTechnician || '',
      assignedMaintenanceCenter: ticket.assignedMaintenanceCenter || '',
      assignedCallCenter: ticket.assignedCallCenter || '',
      estimatedCost: ticket.estimatedCost || 0,
      estimatedDuration: ticket.estimatedDuration || '',
      notes: ticket.notes || '',
      tags: ticket.tags || [],
      sparePartsWithCost: ticket.sparePartsWithCost || '',
      sparePartsWithoutCost: ticket.sparePartsWithoutCost || '',
      invoiceDate: ticket.invoiceDate || '',
      deliveryDate: ticket.deliveryDate || '',
      maintenanceEndDate: ticket.maintenanceEndDate || '',
      maintenanceEndTime: ticket.maintenanceEndTime || '',
      deliveryTime: ticket.deliveryTime || '',
      
      followUpAccessibility: ticket.followUp?.accessibility || 0,
      followUpMaintenanceTime: ticket.followUp?.maintenanceTime || 0,
      followUpCenterDealing: ticket.followUp?.centerDealing || 0,
      followUpDeliveryProcedures: ticket.followUp?.deliveryProcedures || 0,
      followUpRepurchase: ticket.followUp?.repurchase || '',
      followUpNotes: ticket.followUpNotes || '',
      followUpDate: ticket.followUpDate || '',
      followUpBy: ticket.followUpBy || ''
  });
    
  };

  const handleUpdateTicket = async (e) => {
    e.preventDefault();
    if (!editingTicket) return;
    if (TICKET_TERMINAL_STATUSES.includes(editingTicket.status) && !hasPerm(appUser, 'editClosedTickets')) {
      showError('التذكرة دي مقفولة، ومش مسموح لك تعدّل التذاكر المقفولة.');
      return;
    }
    if (!assignPermsOk(editFormData, editingTicket)) return;
    if ((editFormData.status || '') !== (editingTicket.status || '') && !requirePerm(appUser, 'changeTicketStatus')) return;

    setGlobalLoading(true);
    
    try {
      const ticketRef = doc(db, 'tickets', editingTicket.id);
      
      /** @type {Record<string, any>} */
      const updateData = {
        customerName: editFormData.customerName,
        customerPhone: normalizePhone(editFormData.customerPhone) || editFormData.customerPhone,
        secondPhone: editFormData.secondPhone,
        landline: editFormData.landline,
        customerEmail: editFormData.customerEmail,
        customerAddress: editFormData.customerAddress,
        governorate: editFormData.governorate,
        city: editFormData.city,
        warrantyStatus: editFormData.warrantyStatus,
        warrantyPeriod: editFormData.warrantyPeriod,
        device: editFormData.device,
        deviceType: editFormData.deviceType,
        deviceModel: editFormData.deviceModel,
        deviceSerial: editFormData.deviceSerial,
        productCode: editFormData.productCode || '',
        // 🆕 كانت مش بتتحفظ خالص عند التعديل - يعني تعديل كود العطل بعد
        // الإنشاء مكانش بيتسجل فعليًا حتى لو غيّرته في الفورم
        mainFaultCode: editFormData.mainFaultCode || '',
        mainFaultDescription: editFormData.mainFaultDescription || '',
        subFaultCode: editFormData.subFaultCode || '',
        subFaultDescription: editFormData.subFaultDescription || '',
        ...(editFormData.subFaultId ? { productId: editFormData.productId || '', modelId: editFormData.modelId || '', mainFaultId: editFormData.mainFaultId || '', subFaultId: editFormData.subFaultId } : {}),
        additionalFaults: editFormData.additionalFaults || [],
        issue: editFormData.issue,
        status: editFormData.status,
        priority: editFormData.priority,
        ticketType: editFormData.ticketType,
        source: editFormData.source,
        nearestBranch: editFormData.nearestBranch,
        assignedTechnician: editFormData.assignedTechnician,
        assignedMaintenanceCenter: editFormData.assignedMaintenanceCenter,
        assignedCallCenter: editFormData.assignedCallCenter,
        estimatedCost: editFormData.estimatedCost,
        estimatedDuration: editFormData.estimatedDuration,
        notes: editFormData.notes,
        tags: editFormData.tags,
        // 🛠️ FIX: كان مش بيتعمل rebuild لـ searchTokens عند التعديل، فلو
        // غيرت الموديل أو كود المنتج أو وصف العطل بعد إنشاء التذكرة، البحث
        // كان بيفضل شغال بالبيانات القديمة (أو مش بيلاقيها خالص)
        searchTokens: buildSearchTokens(
          editFormData.customerName, editFormData.customerPhone, editFormData.ticketNumber,
          editFormData.assignedTechnician, editFormData.assignedMaintenanceCenter,
          editFormData.device, editFormData.deviceSerial, editFormData.deviceModel,
          editFormData.productCode, editFormData.issue, editFormData.notes
        ),
        sparePartsWithCost: editFormData.sparePartsWithCost || '',
        sparePartsWithoutCost: editFormData.sparePartsWithoutCost || '',
        invoiceDate: editFormData.invoiceDate || '',
        deliveryDate: editFormData.deliveryDate || '',
        maintenanceEndDate: editFormData.maintenanceEndDate || '',
        maintenanceEndTime: editFormData.maintenanceEndTime || '',
        deliveryTime: editFormData.deliveryTime || '',

        // ✅ Follow up
          followUp: {
            accessibility: Number(editFormData.followUpAccessibility) || 0,
            maintenanceTime: Number(editFormData.followUpMaintenanceTime) || 0,
            centerDealing: Number(editFormData.followUpCenterDealing) || 0,
            deliveryProcedures: Number(editFormData.followUpDeliveryProcedures) || 0,
            repurchase: editFormData.followUpRepurchase || ''
          },
          followUpNotes: editFormData.followUpNotes || '',
          followUpDate: editFormData.followUpDate || ymdLocal(),
          followUpBy: editFormData.followUpBy || appUser.name,
          
        updatedAt: serverTimestamp()
      };
      
      const snap = await getDoc(ticketRef);
      const beforeData = snap.data() || {};
      const currentHistory = beforeData.history || [];

      // 🛠️ FIX: كان بيتسجل سطر عام "تم تعديل بيانات التذكرة من قبل المستخدم"
      // من غير أي تفاصيل عن اللي اتغير فعليًا. دلوقتي بنقارن كل حقل قبل
      // وبعد الحفظ، ونسجل بالظبط "الحقل الفلاني اتغير من كذا لكذا"
      const FIELD_LABELS_FOR_HISTORY = {
        customerName: 'اسم العميل', customerPhone: 'هاتف العميل', warrantyStatus: 'حالة الضمان',
        warrantyPeriod: 'فترة الضمان', device: 'الجهاز', deviceModel: 'الموديل', deviceSerial: 'السيريال',
        productCode: 'كود المنتج', issue: 'وصف المشكلة', status: 'الحالة', priority: 'الأولوية',
        ticketType: 'نوع التذكرة', source: 'المصدر', assignedTechnician: 'الفني المسؤول',
        assignedMaintenanceCenter: 'مركز الصيانة', assignedCallCenter: 'الكول سنتر',
        estimatedCost: 'التكلفة التقديرية', estimatedDuration: 'المدة التقديرية', notes: 'الملاحظات',
        maintenanceEndDate: 'تاريخ انتهاء الصيانة', deliveryDate: 'تاريخ التسليم'
      };
      const displayVal = (key, val) => {
        if (key === 'status') return TICKET_STATUSES.find(s => s.value === val)?.label || val || '-';
        return (val === '' || val === undefined || val === null) ? '-' : String(val);
      };
      const changeLines = Object.keys(FIELD_LABELS_FOR_HISTORY)
        .filter(key => String(beforeData[key] ?? '') !== String(updateData[key] ?? ''))
        .map(key => `${FIELD_LABELS_FOR_HISTORY[key]}: "${displayVal(key, beforeData[key])}" ← "${displayVal(key, updateData[key])}"`);

      const history = changeLines.length > 0
        ? [...currentHistory, {
            action: 'تعديل بيانات التذكرة',
            timestamp: new Date().toISOString(),
            by: appUser.name,
            details: changeLines.join(' | ')
          }]
        : currentHistory;
      updateData.history = history;

      // 🛠️ FIX: تغيير الحالة من فورم التعديل مكانش بيتسجل في statusHistory (ولا بيجهّز
      // رابط التقييم)، فحسابات وقت الصيانة والـ SLA كانت بتطلع غلط للتذاكر دي.
      if (updateData.status && updateData.status !== beforeData.status) {
        updateData.statusHistory = [...(beforeData.statusHistory || []), {
          status: updateData.status,
          timestamp: new Date().toISOString(),
          by: appUser.name
        }];
        if (TICKET_TERMINAL_STATUSES.includes(updateData.status) && !beforeData.ratingToken) {
          updateData.ratingToken = makeRatingToken();
        }
      }
      
      await updateDoc(ticketRef, updateData);
      recordAudit({ coll: 'tickets', docId: editingTicket.id, label: `تعديل التذكرة ${beforeData.ticketNumber || ''}`, before: beforeData, patch: updateData, user: appUser });
      showSuccess("تم تحديث التذكرة");
      refreshTrackingIfAny({ ...beforeData, ...updateData }, trackingOpts({ ...beforeData, ...updateData }));
      
      setEditingTicket(null);
      setEditFormData({});
      loadTickets(currentTicketsPage);
      
      if (fullTicketView?.id === editingTicket.id) {
        setFullTicketView({ ...fullTicketView, ...updateData });
      }
      // 🛠️ FIX: بعد حفظ التعديل كان بيرجعك لقايمة التذاكر بدل ما يفتحلك
      // نفس التذكرة تاني - يعني تفقد كل السياق (قطع الغيار، السجل،
      // الأزرار التانية) وتحتاج تدور عليها وتفتحها من الأول.
      setShowFullTicketModal(true);
    } catch (error) {
      console.error(error);
      showError("حصلت مشكلة في تحديث التذكرة: " + error.message);
    }
    
    setGlobalLoading(false);
  };

  return { assignPermsOk, handleAddTicket, resetNewTicket, handleViewHistory, closeEditModal, openEditModal, handleUpdateTicket };
}
