import { showConfirm, showInfo, showError, showSuccess } from '../../utils/alerts';
import { mustRequestParts } from '../../utils/partsRequest';
import { normalizeSearch } from '../../utils/search';
import { getPartsSourceWarehouse, getPartsSourceName } from '../../utils/branch';
import { searchInventory } from '../../utils/inventorySearch';
import { getDocs, query, collection, where } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { describeMatchResult } from '../../utils/productCodeMatch';
import { resolveProductCode } from '../../utils/productCodeLookup';
import { requirePerm } from '../../utils/permissions';

// أكواد الأعطال وربط القطع بالكود واختيار العميل في فورم التذكرة
// (اتنقلت من EnhancedTicketManager.jsx زي ما هي — الحالة والدوال التانية بتيجي من الشاشة في ctx)
export function useTicketFaultCodes(ctx) {
  const {
    appUser, editMainFaults, editSelectedMainFaultId, editSelectedModelId, editSelectedProductId, editSubFaults, editingTicket, handleAddSparePart, linkSeqRef, mainFaults, newTicket, newTicketSpareParts, selectedMainFaultId, selectedModelId, selectedProductId, selectedSubFaultId, setCustomerSearch, setEditFormData, setEditProductSearchInput, setEditSelectedMainFaultId, setEditSelectedModelId, setEditSelectedProductId, setEditSelectedSubFaultId, setNewTicket, setNewTicketSpareParts, setProductSearchInput, setSearchingSpareParts, setSelectedMainFaultId, setSelectedModelId, setSelectedProductId, setSelectedSubFaultId, setShowCustomerDropdown, setSparePartResults, setSparePartSearch, sparePartSearch, subFaults, whName,
  } = ctx;

  const handleEditSelectSubFault = async (subFaultId) => {
    const selected = editSubFaults.find(f => f.id === subFaultId);
    if (selected) {
      setEditSelectedSubFaultId(subFaultId);
      const mainFault = editMainFaults.find(m => m.id === editSelectedMainFaultId);
      setEditFormData(prev => ({
        ...prev,
        mainFaultCode: mainFault?.code || '',
        mainFaultDescription: mainFault?.description || '',
        subFaultCode: selected.code,
        subFaultDescription: selected.description,
        productCode: selected.productCode || '',
        productId: editSelectedProductId || '',
        modelId: editSelectedModelId || '',
        mainFaultId: editSelectedMainFaultId || '',
        subFaultId,
        issue: `${selected.code} - ${selected.description}`
      }));

      // 🆕 نفس ربط قطعة الغيار التلقائي، بس هنا بنكتبها مباشرة على
      // التذكرة الموجودة فعلاً (زي أي إضافة قطعة غيار تانية وقت التعديل)
      if ((selected.productCode || selected.linkedSerial) && editingTicket?.id) {
        const res = await lookupInventoryByProductCode(selected.productCode, selected.linkedSerial);
        if (res.item) {
          // 🛠️ في التعديل القطعة كانت بتتضاف وتتخصم من المخزن أول ما تختار الكود — حتى لو كنت بتجرّب
          // أكواد أو اخترت كود غلط وغيّرته (القطعة الغلط تفضل على التذكرة). دلوقتي بنسأل الأول.
          const ok = await showConfirm(
            'ربط قطعة الغيار',
            `كود العطل ${selected.code} مربوط بالقطعة:\n«${res.item.name}» — سيريال ${res.item.serialNumber || '-'} — ${res.item.price} ج\n\n${mustRequestParts(appUser) ? 'مالكش مخزن: نبعت طلب بيها للمخزن الرئيسي (والتذكرة تتعلّق لحد الموافقة)؟' : 'تتضاف للتذكرة وتتخصم من المخزن؟'}`
          );
          if (!ok) return;
          // skipIfExists: بيقرأ التذكرة من القاعدة وقت الإضافة (مش من نسخة قديمة في الشاشة)
          // فمفيش تكرار لو الكود اتختار مرتين أو اتضغط بسرعة
          const added = await handleAddSparePart(editingTicket.id, res.item, { skipIfExists: true, skipConfirm: true });
          if (added) showInfo(`تم ربط قطعة الغيار "${res.item.name}" تلقائيًا بكود العطل ده`);
        } else {
          showLinkCandidates(res, selected.productCode);
        }
      }
    }
  };

  // 🆕 بحث عن قطعة غيار حقيقية في المخزون لإضافتها للتذكرة
  const handleSearchSparePart = async (e) => {
    if (e) e.preventDefault();
    const term = normalizeSearch(sparePartSearch);
    if (!term) return;
    setSearchingSpareParts(true);
    try {
      // 🔗 القطعة بتتخصم من المخزن اللي اتاخدت منه، فالفرع يدوّر في مخزنه بس (المدير والمخزن الرئيسي يشوفوا الكل)
      const seeAllStock = appUser.role === 'admin' || appUser.role === 'main_warehouse_manager';
      // 🛠️ نفس بحث نقطة البيع: سيريال مطابق + أي جزء من الاسم/السيريال (utils/inventorySearch)
      // 📦 الموظف اللي مالوش مخزن بيدوّر في المخزن الرئيسي (اللي هيطلب منه)
      const searchWh = mustRequestParts(appUser) ? getPartsSourceWarehouse() : (seeAllStock ? '' : (appUser.assignedWarehouseId || 'main'));
      const { items } = await searchInventory(sparePartSearch, { warehouseId: searchWh, max: 30 });
      setSparePartResults(items);
      if (!items.length) showInfo('مفيش قطعة بالاسم/الكود ده في المخزن' + (seeAllStock ? '' : ' بتاعك'));
    } catch {
      showError('فشل البحث عن قطع الغيار');
    }
    setSearchingSpareParts(false);
  };

  // 🆕 محاولة استرجاع اختيار المنتج/الموديل/الكود اللي اتسجل وقت إنشاء
  // التذكرة، عشان القوائم المرتبطة تفتح جاهزة بدل ما تبدأ فاضية كل مرة.
  const initEditFaultSelection = async (ticket) => {
    setEditSelectedProductId('');
    setEditSelectedModelId('');
    setEditSelectedMainFaultId('');
    setEditSelectedSubFaultId('');
    setEditProductSearchInput(ticket.device || '');
    if (!ticket.mainFaultCode) return;

    try {
      // 🛠️ كود العطل الرئيسي بيتكرر في أكتر من موديل (مثلاً E01 في الغسالة والتكييف)، وكان بياخد
      // أول واحد يلاقيه — فالتعديل يفتح على موديل/منتج تاني وقطعة الغيار تتربط من منتج مختلف خالص.
      // دلوقتي: المعرّف المحفوظ في التذكرة أولاً، وإلا الكود اللي موديله نفس موديل الجهاز في التذكرة.
      let mainDoc = null;
      if (ticket.mainFaultId) {
        const s1 = await getDocs(query(collection(db, 'mainFaultCodes'), where('__name__', '==', ticket.mainFaultId)));
        if (!s1.empty) mainDoc = s1.docs[0];
      }
      if (!mainDoc) {
        const mainSnap = await getDocs(query(collection(db, 'mainFaultCodes'), where('code', '==', ticket.mainFaultCode)));
        if (mainSnap.empty) return;
        if (mainSnap.size === 1) mainDoc = mainSnap.docs[0];
        else {
          const modelIds = [...new Set(mainSnap.docs.map((d) => d.data().modelId).filter(Boolean))].slice(0, 30);
          const ms = modelIds.length ? await getDocs(query(collection(db, 'models'), where('__name__', 'in', modelIds))) : { docs: [] };
          const want = normalizeSearch(ticket.deviceModel || '');
          const modelMatch = ms.docs.find((m) => want && normalizeSearch(m.data().name || '') === want);
          if (ticket.modelId || modelMatch) {
            const mid = ticket.modelId || modelMatch.id;
            mainDoc = mainSnap.docs.find((d) => d.data().modelId === mid) || null;
          }
          // مش عارفين أنهي موديل → نسيب الاختيار للموظف بدل ما نفتح على موديل غلط
          if (!mainDoc) return;
        }
      }
      const modelId = mainDoc.data().modelId;
      if (!modelId) return;

      const modelSnap = await getDocs(query(collection(db, 'models'), where('__name__', '==', modelId)));
      const productId = modelSnap.empty ? '' : modelSnap.docs[0].data().productId;

      if (productId) setEditSelectedProductId(productId);
      setEditSelectedModelId(modelId);
      setEditSelectedMainFaultId(mainDoc.id);

      if (ticket.subFaultCode) {
        if (ticket.subFaultId) setEditSelectedSubFaultId(ticket.subFaultId);
        else {
          const subSnap = await getDocs(query(
            collection(db, 'subFaultCodes'),
            where('mainFaultId', '==', mainDoc.id),
            where('code', '==', ticket.subFaultCode)
          ));
          if (subSnap.size === 1) setEditSelectedSubFaultId(subSnap.docs[0].id);
        }
      }
    } catch (error) {
      // مش مشكلة كبيرة لو فشلت الاسترجاع التلقائي - المستخدم يقدر يختار يدوي
      console.error('Failed to restore fault code selection:', error);
    }
  };

  // لو الكود ينطبق على أكتر من صنف: نعرض المرشحين في نتايج بحث قطع الغيار عشان الموظف يختار بضغطة
  const showLinkCandidates = (res, code) => {
    showInfo(describeMatchResult(res, code, whName, mustRequestParts(appUser) ? { sourceName: getPartsSourceName() } : {}));
    if ((res.status === 'ambiguous' || res.status === 'unique') && res.candidates?.length) {
      setSparePartSearch(String(code));
      setSparePartResults(res.candidates);
    }
  };

  const lookupInventoryByProductCode = async (productCode, linkedSerial = '') => {
    if (!productCode && !linkedSerial) return { status: 'none', item: null, candidates: [] };
    try {
      // 🛠️ المطابقة بقت في utils/productCodeLookup (مشتركة مع شاشة الإعدادات):
      // الربط التلقائي بيحصل بس لو التطابق مؤكد لصنف واحد، والأفضلية للنسخة اللي
      // فيها كمية في مخزن المستخدم، وإلا بنعرض المرشحين ونسيب المستخدم يختار.
      // 🛠️ موظف الفرع كان بيتربطله قطعة من المخزن الرئيسي (وتتخصم منه) لو مخزنه مفيهوش —
      // دلوقتي نفس قاعدة البحث اليدوي: الفرع من مخزنه بس، والأدمن/المخزن الرئيسي من أي مخزن
      const seeAllStock = appUser?.role === 'admin' || appUser?.role === 'main_warehouse_manager';
      const requestOnly = mustRequestParts(appUser);
      const res = await resolveProductCode(productCode, requestOnly ? getPartsSourceWarehouse() : (appUser?.assignedWarehouseId || 'main'), { ownOnly: !seeAllStock, linkedSerial });
      if (!res.item) return res;
      const d = res.item;
      // 🛠️ "unique" = الكود جزء من اسم صنف واحد بس — ده تخمين، فمبقاش بيتربط لوحده:
      // بيظهر للموظف كاقتراح يختاره بضغطة لو هو الصح
      if (res.status === 'unique') return { ...res, item: null, candidates: [d] };
      return { ...res, item: { id: d.id, serialNumber: d.serialNumber, name: d.name, price: Number(d.price) || 0, quantity: 1, warehouseId: d.warehouseId || 'main' } };
    } catch (error) {
      console.error('Failed to auto-link product code:', error);
      return { status: 'none', item: null, candidates: [] };
    }
  };

  const handleSelectSubFault = async (subFaultId) => {
    const selected = subFaults.find(f => f.id === subFaultId);
    linkSeqRef.current += 1;
    if (selected) {
      setSelectedSubFaultId(subFaultId);
      const mainFault = mainFaults.find(m => m.id === selectedMainFaultId);
      setNewTicket(prev => ({
        ...prev,
        mainFaultCode: mainFault?.code || '',
        mainFaultDescription: mainFault?.description || '',
        subFaultCode: selected.code,
        subFaultDescription: selected.description,
        productCode: selected.productCode || '',
        // 🆕 المعرّفات نفسها (الكود لوحده بيتكرر في أكتر من موديل) — عشان التعديل يفتح على نفس الموديل
        productId: selectedProductId || '',
        modelId: selectedModelId || '',
        mainFaultId: selectedMainFaultId || '',
        subFaultId,
        // 🛠️ FIX: كان بيمسح وصف المشكلة اللي الموظف كتبه ويحط مكانه نص الكود
        issue: prev.issue && prev.issue.trim() ? prev.issue : `${selected.code} - ${selected.description}`
      }));

      // 🆕 لو كود العطل ده مرتبط بكود منتج، ندوّر عليه في المخزون
      // ونضيفه كقطعة غيار تلقائيًا من غير ما المستخدم يدوّر عليه يدوي.
      // لو المستخدم غيّر الكود الفرعي، القطعة اللي اتربطت تلقائياً بالكود اللي قبله لازم تتشال
      // (القطع اللي اضافها يدوياً مبتتأثرش)
      setNewTicketSpareParts(prev => prev.filter(p => !p.autoLinkedFrom || p.autoLinkedFrom === subFaultId));
      if (selected.productCode || selected.linkedSerial) {
        // 🛠️ لو الموظف غيّر الكود بسرعة، نتيجة البحث القديمة كانت بتوصل بعد الجديدة
        // وتضيف قطعة الكود الأولاني على التذكرة. دلوقتي أي نتيجة قديمة بتتجاهل.
        const seq = ++linkSeqRef.current;
        const res = await lookupInventoryByProductCode(selected.productCode, selected.linkedSerial);
        if (seq !== linkSeqRef.current) return;
        if (res.item) {
          const found = { ...res.item, autoLinkedFrom: subFaultId };
          setNewTicketSpareParts(prev => prev.some(p => p.id === found.id) ? prev : [...prev, found]);
          showInfo(`تم ربط قطعة الغيار "${found.name}" تلقائيًا بكود العطل ده`);
        } else {
          showLinkCandidates(res, selected.productCode);
        }
      }
    }
  };

  // 🆕 إدارة قطع الغيار المختارة وقت إنشاء التذكرة (لسه محلية، هتتحفظ
  // فعليًا مع التذكرة نفسها لما تتحفظ)
  const handleAddNewTicketSparePart = (item) => {
    if (!requirePerm(appUser, 'addSpareParts')) return;
    if (newTicketSpareParts.some(p => p.id === item.id)) {
      showError('القطعة دي مضافة بالفعل');
      return;
    }
    if (mustRequestParts(appUser) && !newTicketSpareParts.length) showInfo(`مالكش مخزن: القطع دي هتتطلب من ${getPartsSourceName()} لما تحفظ التذكرة، والتذكرة هتبان متوقفة على القطع لحد الموافقة.`);
    setNewTicketSpareParts(prev => [...prev, {
      id: item.id,
      serialNumber: item.serialNumber,
      name: item.name,
      quantity: 1,
      price: Number(item.price) || 0,
      ...(item.warehouseId ? { warehouseId: item.warehouseId } : {}),
    }]);
    setSparePartResults([]);
    setSparePartSearch('');
  };

  const handleRemoveNewTicketSparePart = (itemId) => {
    setNewTicketSpareParts(prev => prev.filter(p => p.id !== itemId));
  };

  const handleNewTicketSparePartQtyChange = (itemId, qty) => {
    setNewTicketSpareParts(prev => prev.map(p => p.id === itemId ? { ...p, quantity: Math.max(1, Number(qty) || 1) } : p));
  };

  // 🆕 إضافة كود عطل رئيسي/فرعي إضافي لنفس التذكرة (ممكن يكون فيها أكتر
  // من عطل واحد)، بدون ما نفقد اختيار العطل الأول اللي اتسجل في الحقول
  // الأساسية mainFaultCode/subFaultCode
  const handleAddAnotherFault = async () => {
    if (!selectedSubFaultId) {
      showError('اختار كود عطل فرعي الأول');
      return;
    }
    const selected = subFaults.find(f => f.id === selectedSubFaultId);
    const mainFault = mainFaults.find(m => m.id === selectedMainFaultId);
    if (!selected || !mainFault) return;

    const newFault = {
      mainFaultCode: mainFault.code,
      mainFaultDescription: mainFault.description,
      subFaultCode: selected.code,
      subFaultDescription: selected.description
    };

    setNewTicket(prev => {
      // لو الحقول الأساسية فاضية، سجّل العطل ده فيها بدل ما يتحط في القائمة
      if (!prev.mainFaultCode) {
        return { ...prev, ...newFault, productCode: selected.productCode || prev.productCode };
      }
      // لو مكرر (نفس الكود الفرعي) متضيفوش تاني
      if (prev.additionalFaults.some(f => f.subFaultCode === newFault.subFaultCode)) {
        showError('كود العطل ده مضاف بالفعل');
        return prev;
      }
      return { ...prev, additionalFaults: [...prev.additionalFaults, newFault] };
    });

    // نصفّي اختيار الكود الفرعي بس (نسيب المنتج/الموديل عشان يقدر يختار عطل تاني بسهولة)
    setSelectedMainFaultId('');
    setSelectedSubFaultId('');

    // 🆕 أكواد العطل الإضافية كمان بتربط قطعة الغيار بتاعتها (قبل كده الكود الأول بس)
    if ((selected.productCode || selected.linkedSerial) && !newTicketSpareParts.some((p) => p.autoLinkedExtra === selected.code)) {
      const res = await lookupInventoryByProductCode(selected.productCode, selected.linkedSerial);
      if (res.item) {
        const found = { ...res.item, autoLinkedExtra: selected.code };
        setNewTicketSpareParts((prev) => (prev.some((p) => p.id === found.id) ? prev : [...prev, found]));
        showInfo(`تم ربط قطعة الغيار "${found.name}" تلقائيًا بكود العطل ${selected.code}`);
      } else {
        showLinkCandidates(res, selected.productCode);
      }
    }
  };

  const handleRemoveAdditionalFault = (subFaultCode) => {
    setNewTicket(prev => ({
      ...prev,
      additionalFaults: prev.additionalFaults.filter(f => f.subFaultCode !== subFaultCode)
    }));
    setNewTicketSpareParts(prev => prev.filter(p => p.autoLinkedExtra !== subFaultCode));
  };

  const resetSelections = () => {
    setSelectedProductId('');
    setSelectedModelId('');
    setSelectedMainFaultId('');
    setSelectedSubFaultId('');
    setProductSearchInput('');
  };

  const selectCustomer = (customer) => {
    setNewTicket({
      ...newTicket,
      customerId: customer.id,
      customerName: customer.name || '',
      customerPhone: customer.phone || '',
      secondPhone: customer.secondPhone || '',
      customerEmail: customer.email || '',
      customerAddress: customer.address || '',
      landline: customer.landline || '',
      governorate: customer.governorate || '',
      city: customer.city || ''
    });
    setCustomerSearch('');
    setShowCustomerDropdown(false);
    showSuccess(`تم تحميل بيانات العميل: ${customer.name}`);
  };

  return { handleEditSelectSubFault, handleSearchSparePart, initEditFaultSelection, showLinkCandidates, lookupInventoryByProductCode, handleSelectSubFault, handleAddNewTicketSparePart, handleRemoveNewTicketSparePart, handleNewTicketSparePartQtyChange, handleAddAnotherFault, handleRemoveAdditionalFault, resetSelections, selectCustomer };
}
