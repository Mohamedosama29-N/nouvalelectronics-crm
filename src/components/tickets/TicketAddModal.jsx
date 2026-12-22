import React from 'react';
import { MessageSquare, X, Plus, Package, Loader2, Search, Headphones, Save } from 'lucide-react';
import { TicketIntakeAssist } from '../ai/TicketIntakeAssist';
import { TicketPhotoReader } from '../ai/TicketPhotoReader';
import { EGYPT_GOVERNORATES } from '../../constants/misc';
import { TicketSmartPanel } from '../ai/TicketSmartPanel';
import { getCurrentTimeHHMM } from '../../utils/format';
import { TICKET_STATUSES } from '../../constants/tickets';
import { TicketQualityCheck } from '../ai/TicketQualityCheck';

// مودال إنشاء تذكرة جديدة
// (اتفصل من EnhancedTicketManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function TicketAddModal({ ctx }) {
  const {
    TICKET_SOURCES, TICKET_TYPES, WARRANTY_PERIODS, callCenters, customerSearch, filteredCustomers, handleAddAnotherFault, handleAddNewTicketSparePart, handleAddTicket, handleNewTicketSparePartQtyChange, handleRemoveAdditionalFault, handleRemoveNewTicketSparePart, handleSearchSparePart, handleSelectSubFault, mainFaults, models, newTicket, newTicketSpareParts, productSearchInput, products, searchingSpareParts, selectCustomer, selectedMainFaultId, selectedModelId, selectedProductId, selectedSubFaultId, setCustomerSearch, setNewTicket, setProductSearchInput, setSelectedMainFaultId, setSelectedModelId, setSelectedProductId, setSelectedSubFaultId, setShowAddModal, setShowCustomerDropdown, setSparePartSearch, showAddModal, showCustomerDropdown, sparePartResults, sparePartSearch, subFaults, systemSettings, warehouseMap, appUser, ticketFormErrors,
  } = ctx;
  // الخانة الإجبارية الناقصة بتتعلّم بالأحمر بعد ما يدوس «حفظ»
  const fieldErr = (k) => ((ticketFormErrors || []).includes(k) ? ' !border-rose-500 ring-2 ring-rose-200' : '');
  return (
    showAddModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-4xl shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl text-slate-800 dark:text-white flex items-center gap-2">
                <MessageSquare className="text-teal-600"/> إنشاء تذكرة صيانة جديدة
              </h3>
              <button aria-label="إغلاق" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-rose-600"><X size={24}/></button>
            </div>
            
           <form onSubmit={handleAddTicket} className="space-y-4">
  {/* 📋 إدخال ذكي من رسالة العميل */}
  <TicketIntakeAssist systemSettings={systemSettings} onApply={(prefill) => setNewTicket((p) => ({ ...p, ...prefill }))} />
  {/* 📷 قراءة الفاتورة / ملصق السيريال من صورة */}
  <TicketPhotoReader systemSettings={systemSettings} onApply={({ __appendNotes, ...prefill }) => setNewTicket((p) => ({ ...p, ...prefill, ...(__appendNotes ? { notes: [p.notes, __appendNotes].filter(Boolean).join('\n') } : {}) }))} />
  {/* البحث عن عميل */}
  <div className="relative">
    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">البحث عن عميل موجود</label>
    <input 
      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl text-sm bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
      placeholder="ابحث عن عميل مسجل..."
      value={customerSearch}
      onChange={e => { setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
      onFocus={() => setShowCustomerDropdown(true)}
    />
    {showCustomerDropdown && filteredCustomers.length > 0 && (
      <div className="absolute z-20 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl mt-1 shadow-lg max-h-48 overflow-y-auto">
        {filteredCustomers.map(c => (
          <button key={c.id} type="button" onClick={() => selectCustomer(c)} className="w-full p-3 text-right hover:bg-slate-50 dark:hover:bg-slate-700 border-b last:border-0">
            <span className="font-bold block text-sm">{c.name}</span>
            <span className="text-xs text-slate-500">{c.phone}</span>
          </button>
        ))}
      </div>
    )}
  </div>

  {/* معلومات العميل الأساسية */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">اسم العميل *</label>
      <input required className={`w-full border p-3 rounded-xl text-sm${fieldErr('customerName')}`} value={newTicket.customerName} onChange={e => setNewTicket({...newTicket, customerName: e.target.value})} />
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">رقم الموبايل *</label>
      <input required className={`w-full border p-3 rounded-xl text-sm font-mono${fieldErr('customerPhone')}`} value={newTicket.customerPhone} onChange={e => setNewTicket({...newTicket, customerPhone: e.target.value})} dir="ltr" />
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">رقم ثاني</label>
      <input className="w-full border p-3 rounded-xl text-sm font-mono" value={newTicket.secondPhone} onChange={e => setNewTicket({...newTicket, secondPhone: e.target.value})} dir="ltr" />
    </div>
  </div>
  
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">تليفون أرضي</label>
      <input className="w-full border p-3 rounded-xl text-sm font-mono" value={newTicket.landline} onChange={e => setNewTicket({...newTicket, landline: e.target.value})} dir="ltr" />
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">البريد الإلكتروني</label>
      <input type="email" className="w-full border p-3 rounded-xl text-sm" value={newTicket.customerEmail} onChange={e => setNewTicket({...newTicket, customerEmail: e.target.value})} />
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">العنوان</label>
      <input className="w-full border p-3 rounded-xl text-sm" value={newTicket.customerAddress} onChange={e => setNewTicket({...newTicket, customerAddress: e.target.value})} />
    </div>
  </div>

  {/* المحافظة والمدينة */}
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">المحافظة</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.governorate || ''} onChange={e => setNewTicket({...newTicket, governorate: e.target.value})}>
        <option value="">-- اختر المحافظة --</option>
        {EGYPT_GOVERNORATES.map(gov => <option key={gov} value={gov}>{gov}</option>)}
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">المدينة / المنطقة</label>
      <input className="w-full border p-3 rounded-xl text-sm" value={newTicket.city || ''} onChange={e => setNewTicket({...newTicket, city: e.target.value})} placeholder="مثال: مدينة نصر" />
    </div>
  </div>

  {/* القوائم المتتالية */}
  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl">
    <div>
      <label className="block text-xs font-bold mb-1 text-teal-800 dark:text-teal-300">مجموعة المنتج *</label>
      {/* 🆕 FIX: تحويل الليستة لخانة قابلة للكتابة (بحث مباشر) بدل السكرول في
          ليستة طويلة - اكتب أي جزء من اسم المنتج وهيبان في الاقتراحات */}
      <input
        list="products-datalist"
        className={`w-full border p-3 rounded-xl text-sm bg-white dark:bg-slate-900${fieldErr('device')}`}
        placeholder="اكتب اسم المنتج للبحث..."
        value={productSearchInput}
        onChange={e => {
          const typed = e.target.value;
          setProductSearchInput(typed);
          const matched = products.find(p => p.name === typed);
          setSelectedModelId('');
          setSelectedMainFaultId('');
          setSelectedSubFaultId('');
          if (matched) {
            setSelectedProductId(matched.id);
            setNewTicket(prev => ({ ...prev, device: matched.name }));
          } else {
            setSelectedProductId('');
          }
        }}
      />
      <datalist id="products-datalist">
        {products.map(p => <option key={p.id} value={p.name} />)}
      </datalist>
    </div>

    <div>
      <label className="block text-xs font-bold mb-1 text-teal-800 dark:text-teal-300">الموديل *</label>
      <select className={`w-full border p-3 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50${fieldErr('deviceModel')}`} value={selectedModelId} onChange={e => {
        setSelectedModelId(e.target.value);
        setSelectedMainFaultId('');
        setSelectedSubFaultId('');
        const model = models.find(m => m.id === e.target.value);
        setNewTicket(prev => ({ ...prev, deviceModel: model?.name || '' }));
      }} disabled={!selectedProductId}>
        <option value="">-- اختر الموديل --</option>
        {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </div>

    <div>
      <label className="block text-xs font-bold mb-1 text-amber-800 dark:text-amber-300">كود العطل الرئيسي</label>
      <select className="w-full border p-3 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50" value={selectedMainFaultId} onChange={e => {
        setSelectedMainFaultId(e.target.value);
        setSelectedSubFaultId('');
      }} disabled={!selectedModelId}>
        <option value="">-- اختر الكود الرئيسي --</option>
        {mainFaults.map(f => <option key={f.id} value={f.id}>{f.code} - {f.description}</option>)}
      </select>
    </div>

    <div>
      <label className="block text-xs font-bold mb-1 text-purple-800 dark:text-purple-300">كود العطل الفرعي</label>
      <select className="w-full border p-3 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50" value={selectedSubFaultId} onChange={e => handleSelectSubFault(e.target.value)} disabled={!selectedMainFaultId}>
        <option value="">-- اختر الكود الفرعي --</option>
        {subFaults.map(f => (
          <option key={f.id} value={f.id}>{f.code} - {f.description}</option>
        ))}
      </select>
    </div>
  </div>

  {/* 🆕 إمكانية إضافة أكتر من كود عطل رئيسي/فرعي لنفس التذكرة */}
  {(newTicket.mainFaultCode || selectedSubFaultId) && (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleAddAnotherFault}
        className="self-start text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
      >
        <Plus size={14}/> إضافة كود عطل تاني لنفس التذكرة
      </button>
      {newTicket.mainFaultCode && (
        <div className="bg-teal-50 dark:bg-teal-900/20 border border-teal-200 dark:border-teal-800 rounded-lg p-2 text-xs">
          <span className="font-bold">العطل الأساسي:</span> {newTicket.mainFaultCode} - {newTicket.subFaultCode} ({newTicket.subFaultDescription})
        </div>
      )}
      {newTicket.additionalFaults.length > 0 && (
        <div className="space-y-1.5">
          {newTicket.additionalFaults.map((f, idx) => (
            <div key={idx} className="flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs">
              <span>{f.mainFaultCode} - {f.subFaultCode} ({f.subFaultDescription})</span>
              <button type="button" onClick={() => handleRemoveAdditionalFault(f.subFaultCode)} className="text-rose-500 hover:text-rose-700">
                <X size={14}/>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )}

  {/* السيريال */}
  <div>
    <label className="block text-xs font-bold mb-1">الجهاز (السيريال التسلسلي) *</label>
    <input className={`w-full border p-3 rounded-xl text-sm font-mono${fieldErr('deviceSerial')}`} value={newTicket.deviceSerial} onChange={e => setNewTicket({...newTicket, deviceSerial: e.target.value})} placeholder="السيريال التسلسلي" />
  </div>

  {/* 🆕 كود المنتج - كان بيتعبى تلقائي بس من شيت أكواد الأعطال ومش ظاهر
      خالص في التذكرة. دلوقتي ظاهر، اختياري، وقابل للتعديل اليدوي */}
  <div>
    <label className="block text-xs font-bold mb-1">كود المنتج <span className="text-slate-400 font-normal">(اختياري)</span></label>
    <input className="w-full border p-3 rounded-xl text-sm font-mono" value={newTicket.productCode} onChange={e => setNewTicket({...newTicket, productCode: e.target.value})} placeholder="كود المنتج (لو موجود)" />
  </div>

  {/* 🆕 اختيار قطع الغيار المطلوبة من المخزون وقت إنشاء التذكرة نفسها -
      بتتحفظ مع التذكرة مباشرة، وتقدر تعمل منها فاتورة بضغطة واحدة بعد كده
      وهتتحط تلقائي في نقطة البيع مرتبطة بالمخزون الحقيقي. */}
  <div className="md:col-span-2 bg-purple-50/40 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/40 rounded-xl p-4 space-y-3">
    <p className="text-xs font-bold text-purple-700 dark:text-purple-400 flex items-center gap-1">
      <Package size={14}/> قطع الغيار المطلوبة <span className="text-slate-400 font-normal">(اختياري - تقدر تضيفها دلوقتي أو بعدين)</span>
    </p>
    <div className="flex gap-2">
      <input
        className="flex-1 border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900"
        placeholder="ابحث بالاسم أو السيريال..."
        value={sparePartSearch}
        onChange={e => setSparePartSearch(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSearchSparePart(); } }}
      />
      <button type="button" onClick={() => handleSearchSparePart()} className="bg-teal-600 text-white px-4 rounded-xl font-bold text-sm flex items-center gap-1">
        {searchingSpareParts ? <Loader2 size={14} className="animate-spin"/> : <Search size={14}/>} بحث
      </button>
    </div>

    {sparePartResults.length > 0 && (
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-700 max-h-48 overflow-y-auto">
        {sparePartResults.map(item => (
          <button
            type="button"
            key={item.id}
            onClick={() => handleAddNewTicketSparePart(item)}
            className="w-full text-right px-3 py-2 hover:bg-teal-50 dark:hover:bg-teal-900/30 flex items-center justify-between gap-2 bg-white dark:bg-slate-900"
          >
            <div>
              <p className="font-bold text-sm">{item.name}</p>
              <p className="text-xs text-slate-400 font-mono">{item.serialNumber} - متاح: {item.quantity}{item.warehouseId ? ` · ${(typeof warehouseMap?.[item.warehouseId] === "string" ? warehouseMap[item.warehouseId] : warehouseMap?.[item.warehouseId]?.name) || item.warehouseId}` : ''}</p>
            </div>
            <span className="text-xs font-bold text-teal-600">{item.price} ج</span>
          </button>
        ))}
      </div>
    )}

    {newTicketSpareParts.length > 0 && (
      <div className="space-y-2">
        {newTicketSpareParts.map(p => (
          <div key={p.id} className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm truncate">{p.name}</p>
              <p className="text-xs text-slate-400 font-mono">{p.serialNumber}</p>
            </div>
            <input
              type="number"
              min="1"
              value={p.quantity}
              onChange={e => handleNewTicketSparePartQtyChange(p.id, e.target.value)}
              className="w-14 border rounded-lg p-1.5 text-xs text-center bg-slate-50 dark:bg-slate-800"
            />
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 w-16 text-left">{p.price * p.quantity} ج</span>
            <button type="button" onClick={() => handleRemoveNewTicketSparePart(p.id)} className="text-rose-500 hover:text-rose-700">
              <X size={16}/>
            </button>
          </div>
        ))}
      </div>
    )}
  </div>

  {/* ملاحظات إضافية */}
  <div>
    <label className="block text-xs font-bold mb-1">ملاحظات إضافية</label>
    <textarea rows={2} className="w-full border p-3 rounded-xl text-sm resize-none" value={newTicket.notes} onChange={e => setNewTicket({...newTicket, notes: e.target.value})} placeholder="أي ملاحظات إضافية..." />
  </div>

  {/* 🧠 اقتراحات ذكية: كود العطل، المدة، القطع والتكلفة، أنسب فني */}
  <TicketSmartPanel
    draft={newTicket}
    mainFaults={mainFaults}
    subFaults={subFaults}
    selectedMainFaultId={selectedMainFaultId}
    selectedSubFaultId={selectedSubFaultId}
    onPickMainFault={(id) => { setSelectedMainFaultId(id); setSelectedSubFaultId(''); }}
    onPickSubFault={(id) => handleSelectSubFault(id)}
    technicians={systemSettings?.technicians || []}
    onApply={(patch) => setNewTicket((p) => ({ ...p, ...patch }))}
    systemSettings={systemSettings}
  />

  {/* الضمان والنوع والمصدر */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">حالة الضمان *</label>
      <select className={`w-full border p-3 rounded-xl text-sm${fieldErr('warrantyStatus')}`} value={newTicket.warrantyStatus || ''} onChange={e => {
        const newStatus = e.target.value;
        // 🆕 "غير معرف" يكمل على طول من غير خانة مدة، و"فاتورة اصلاح" بتظهر
        // لها خانة اختيار المدة زي "داخل الضمان" بالظبط
        if (newStatus === 'out_of_warranty' || newStatus === 'unidentified') {
          setNewTicket({ ...newTicket, warrantyStatus: newStatus, warrantyPeriod: newStatus });
        } else {
          setNewTicket({ ...newTicket, warrantyStatus: newStatus, warrantyPeriod: '' });
        }
      }}>
        <option value="">-- اختر --</option>
        <option value="in_warranty">داخل الضمان</option>
        <option value="out_of_warranty">خارج الضمان</option>
        <option value="unidentified">غير معرف</option>
        <option value="repair_invoice">فاتورة اصلاح</option>
      </select>
    </div>
    {(newTicket.warrantyStatus === 'in_warranty' || newTicket.warrantyStatus === 'repair_invoice') && (
      <div>
        <label className="block text-xs font-bold mb-1">فترة الضمان</label>
        <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.warrantyPeriod || ''} onChange={e => setNewTicket({...newTicket, warrantyPeriod: e.target.value})}>
          <option value="">-- اختر الفترة --</option>
          {WARRANTY_PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </div>
    )}
    <div>
      <label className="block text-xs font-bold mb-1">نوع التذكرة</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.ticketType} onChange={e => setNewTicket({...newTicket, ticketType: e.target.value})}>
        <option value="">-- اختر --</option>
        {TICKET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">المصدر</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.source} onChange={e => setNewTicket({...newTicket, source: e.target.value})}>
        <option value="">-- اختر --</option>
        {TICKET_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </div>
  </div>

  {/* قطع غيار */}
  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
    <div>
      <label className="block text-xs font-bold mb-1">قطع غيار بتكلفة</label>
      <textarea rows={3} className="w-full border p-3 rounded-xl text-sm resize-none" value={newTicket.sparePartsWithCost} onChange={e => setNewTicket({...newTicket, sparePartsWithCost: e.target.value})} placeholder="مثال:&#10;• شاشة - 500 ج&#10;• بطارية - 300 ج" />
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">قطع غيار بدون تكلفة</label>
      <textarea rows={3} className="w-full border p-3 rounded-xl text-sm resize-none" value={newTicket.sparePartsWithoutCost} onChange={e => setNewTicket({...newTicket, sparePartsWithoutCost: e.target.value})} placeholder="مثال:&#10;• سلك شحن&#10;• سماعة" />
    </div>
  </div>

  {/* التواريخ */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">تاريخ الفاتورة / الضمان</label>
      <input type="date" className="w-full border p-3 rounded-xl text-sm" value={newTicket.invoiceDate} onChange={e => setNewTicket({...newTicket, invoiceDate: e.target.value})} />
    </div>
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="block text-xs font-bold mb-1">تاريخ انتهاء الصيانة</label>
        <input
          type="date"
          className="w-full border p-3 rounded-xl text-sm"
          value={newTicket.maintenanceEndDate}
          onChange={e => setNewTicket(prev => ({
            ...prev,
            maintenanceEndDate: e.target.value,
            // 🆕 لو المستخدم اختار تاريخ ولسه محددش وقت، بنسجل الوقت الفعلي
            // الحالي تلقائيًا (تقدر تعدّله يدوي بعد كده لو حبيت)
            maintenanceEndTime: e.target.value && !prev.maintenanceEndTime ? getCurrentTimeHHMM() : prev.maintenanceEndTime
          }))}
        />
      </div>
      <div>
        {/* 🆕 توقيت انتهاء الصيانة - كان موجود في البيانات بس مفيش خانة إدخال ليه */}
        <label className="block text-xs font-bold mb-1">الوقت</label>
        <input type="time" className="w-full border p-3 rounded-xl text-sm" value={newTicket.maintenanceEndTime} onChange={e => setNewTicket({...newTicket, maintenanceEndTime: e.target.value})} />
      </div>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="block text-xs font-bold mb-1">تاريخ تسليم العميل</label>
        <input
          type="date"
          className="w-full border p-3 rounded-xl text-sm"
          value={newTicket.deliveryDate}
          onChange={e => setNewTicket(prev => ({
            ...prev,
            deliveryDate: e.target.value,
            deliveryTime: e.target.value && !prev.deliveryTime ? getCurrentTimeHHMM() : prev.deliveryTime
          }))}
        />
      </div>
      <div>
        {/* 🆕 توقيت تسليم العميل - كان موجود في البيانات بس مفيش خانة إدخال ليه */}
        <label className="block text-xs font-bold mb-1">الوقت</label>
        <input type="time" className="w-full border p-3 rounded-xl text-sm" value={newTicket.deliveryTime} onChange={e => setNewTicket({...newTicket, deliveryTime: e.target.value})} />
      </div>
    </div>
  </div>

  {/* الحالة والأولوية والتكلفة */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      {/* 🆕 إمكانية اختيار الحالة عند الإنشاء - كانت دايمًا "إنشاء" تلقائي */}
      <label className="block text-xs font-bold mb-1">الحالة *</label>
      <select className={`w-full border p-3 rounded-xl text-sm${fieldErr('status')}`} value={newTicket.status || ''} onChange={e => setNewTicket({...newTicket, status: e.target.value})}>
        <option value="">-- اختار الحالة --</option>
        {TICKET_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">الأولوية</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.priority} onChange={e => setNewTicket({...newTicket, priority: e.target.value})}>
        <option value="low">منخفضة</option>
        <option value="medium">متوسطة</option>
        <option value="high">عالية</option>
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">التكلفة التقديرية</label>
      <input type="number" min="0" className="w-full border p-3 rounded-xl text-sm text-center" value={newTicket.estimatedCost} onChange={e => setNewTicket({...newTicket, estimatedCost: Number(e.target.value)})} />
    </div>
  </div>

  {/* تعيين مسؤولين */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div>
      <label className="block text-xs font-bold mb-1">الفني المختص</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.assignedTechnician} onChange={e => setNewTicket({...newTicket, assignedTechnician: e.target.value})}>
        <option value="">-- غير محدد --</option>
        {(systemSettings?.technicians || []).map((tech, idx) => <option key={idx} value={tech}>{tech}</option>)}
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">مركز الصيانة الأقرب *</label>
      <select className={`w-full border p-3 rounded-xl text-sm${fieldErr('assignedMaintenanceCenter')}`} value={newTicket.assignedMaintenanceCenter || appUser?.maintenanceCenter || ''} onChange={e => setNewTicket({...newTicket, assignedMaintenanceCenter: e.target.value})}>
        <option value="">-- اختار المركز الأقرب --</option>
        {(systemSettings?.maintenanceCenters || []).map(center => (
          <option key={typeof center === 'string' ? center : center.value} value={typeof center === 'string' ? center : center.name}>
            {typeof center === 'string' ? center : center.name}
          </option>
        ))}
      </select>
    </div>
    <div>
      <label className="block text-xs font-bold mb-1">الكول سنتر</label>
      <select className="w-full border p-3 rounded-xl text-sm" value={newTicket.assignedCallCenter} onChange={e => setNewTicket({...newTicket, assignedCallCenter: e.target.value})}>
        <option value="">-- غير محدد --</option>
        {callCenters.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
      </select>
    </div>
  </div>

  {/* الوسوم */}
  <div>
    <label className="block text-xs font-bold mb-1">الوسوم</label>
    <input className="w-full border p-3 rounded-xl text-sm" value={newTicket.tags?.join(', ')} onChange={e => setNewTicket({...newTicket, tags: e.target.value.split(',').map(t => t.trim())})} placeholder="وسم1, وسم2" />
  </div>

  {/* ===== ✅ قسم Follow up Callcenter ===== */}
  <div className="border-t-2 border-teal-200 dark:border-teal-800 pt-4 mt-4">
    <h4 className="font-black text-lg text-teal-700 dark:text-teal-300 mb-4 flex items-center gap-2">
      <Headphones size={20} className="text-teal-600" />
      Follow up Callcenter
    </h4>
    
    <div className="space-y-4">
      {/* السؤال 1 */}
      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
        <label className="block font-bold text-sm text-slate-700 dark:text-slate-300 mb-2">
          1- سهولة الوصول الى الشركة
        </label>
        <div className="flex flex-wrap gap-2">
          {[1,2,3,4,5,6,7,8,9,10].map(num => (
            <label key={num} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="accessibility"
                value={num}
                checked={newTicket.followUp?.accessibility === num}
                onChange={(e) => setNewTicket({
                  ...newTicket,
                  followUp: {
                    ...newTicket.followUp,
                    accessibility: Number(e.target.value)
                  }
                })}
                className="w-4 h-4 accent-teal-600"
              />
              <span className="text-xs font-bold">{num}</span>
            </label>
          ))}
        </div>
      </div>
      
      {/* السؤال 2 */}
      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
        <label className="block font-bold text-sm text-slate-700 dark:text-slate-300 mb-2">
          2- تقييم وقت الصيانة
        </label>
        <div className="flex flex-wrap gap-2">
          {[1,2,3,4,5,6,7,8,9,10].map(num => (
            <label key={num} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="maintenanceTime"
                value={num}
                checked={newTicket.followUp?.maintenanceTime === num}
                onChange={(e) => setNewTicket({
                  ...newTicket,
                  followUp: {
                    ...newTicket.followUp,
                    maintenanceTime: Number(e.target.value)
                  }
                })}
                className="w-4 h-4 accent-teal-600"
              />
              <span className="text-xs font-bold">{num}</span>
            </label>
          ))}
        </div>
      </div>
      
      {/* السؤال 3 */}
      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
        <label className="block font-bold text-sm text-slate-700 dark:text-slate-300 mb-2">
          3- التعامل داخل مركز الصيانة
        </label>
        <div className="flex flex-wrap gap-2">
          {[1,2,3,4,5,6,7,8,9,10].map(num => (
            <label key={num} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="centerDealing"
                value={num}
                checked={newTicket.followUp?.centerDealing === num}
                onChange={(e) => setNewTicket({
                  ...newTicket,
                  followUp: {
                    ...newTicket.followUp,
                    centerDealing: Number(e.target.value)
                  }
                })}
                className="w-4 h-4 accent-teal-600"
              />
              <span className="text-xs font-bold">{num}</span>
            </label>
          ))}
        </div>
      </div>
      
      {/* السؤال 4 */}
      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
        <label className="block font-bold text-sm text-slate-700 dark:text-slate-300 mb-2">
          4- سهولة اجراءات التسليم و الاستلام
        </label>
        <div className="flex flex-wrap gap-2">
          {[1,2,3,4,5,6,7,8,9,10].map(num => (
            <label key={num} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="deliveryProcedures"
                value={num}
                checked={newTicket.followUp?.deliveryProcedures === num}
                onChange={(e) => setNewTicket({
                  ...newTicket,
                  followUp: {
                    ...newTicket.followUp,
                    deliveryProcedures: Number(e.target.value)
                  }
                })}
                className="w-4 h-4 accent-teal-600"
              />
              <span className="text-xs font-bold">{num}</span>
            </label>
          ))}
        </div>
      </div>
      
      {/* السؤال 5 */}
      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
        <label className="block font-bold text-sm text-slate-700 dark:text-slate-300 mb-2">
          5- حضرتك ممكن تشتري منتجات نوفال مرة اخرى ؟
        </label>
        <div className="flex gap-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="repurchase"
              value="yes"
              checked={newTicket.followUp?.repurchase === 'yes'}
              onChange={(e) => setNewTicket({
                ...newTicket,
                followUp: {
                  ...newTicket.followUp,
                  repurchase: e.target.value
                }
              })}
              className="w-4 h-4 accent-emerald-600"
            />
            <span className="font-bold text-emerald-600">نعم</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="repurchase"
              value="no"
              checked={newTicket.followUp?.repurchase === 'no'}
              onChange={(e) => setNewTicket({
                ...newTicket,
                followUp: {
                  ...newTicket.followUp,
                  repurchase: e.target.value
                }
              })}
              className="w-4 h-4 accent-rose-600"
            />
            <span className="font-bold text-rose-600">لا</span>
          </label>
        </div>
      </div>
      
      {/* ملاحظات التقييم */}
      <div>
        <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
          ملاحظات إضافية عن التقييم
        </label>
        <textarea
          rows={2}
          className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl text-sm resize-none bg-white dark:bg-slate-900"
          value={newTicket.followUpNotes || ''}
          onChange={(e) => setNewTicket({...newTicket, followUpNotes: e.target.value})}
          placeholder="أي ملاحظات إضافية عن تجربة العميل..."
        />
      </div>
    </div>
  </div>

  {/* ✅ مراجعة قبل الحفظ */}
  <TicketQualityCheck draft={newTicket} />

  {/* الأزرار */}
  <div className="flex gap-3 pt-4 border-t">
    <button type="submit" className="flex-1 bg-teal-600 text-white py-3.5 rounded-xl font-bold hover:bg-teal-700 transition-colors flex items-center justify-center gap-2">
      <Save size={18}/> إنشاء التذكرة
    </button>
    <button type="button" onClick={() => setShowAddModal(false)} className="px-6 bg-slate-100 dark:bg-slate-700 py-3.5 rounded-xl font-bold hover:bg-slate-200 transition-colors">
      إلغاء
    </button>
  </div>


              
            </form>
          </div>
          </div>

      )
  );
}
