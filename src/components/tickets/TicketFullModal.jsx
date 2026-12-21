import React from 'react';
import { Edit2, X, User, Wrench as WrenchIcon, Package, Loader2, Search, CalendarDays, Filter, Tag, Headphones, Save, Bell, FileText as FileTextIcon, MessageSquare, Link2 as LinkIcon, Users, Edit, Receipt, Printer } from 'lucide-react';
import { TICKET_STATUSES, TICKET_TERMINAL_STATUSES } from '../../constants/tickets';
import { EGYPT_GOVERNORATES } from '../../constants/misc';
import { getCurrentTimeHHMM, formatDateOnly, formatDate } from '../../utils/format';
import { ymdLocal } from '../../utils/localDate';
import { StatusSelectComp } from './StatusSelectComp';
import { PartsHoldBadge, PartsHoldBanner } from './PartsHoldBadge';
import { linkTo } from '../../utils/router';
import { showSuccess } from '../../utils/alerts';
import { TicketCustomerTools } from '../ai/TicketCustomerTools';
import { TicketExtras } from './TicketExtras';
import { TicketNetworkTools } from '../ai/TicketNetworkTools';
import { TicketAIPanel } from '../ai/TicketAIPanel';
import { TicketInsights } from '../ai/TicketInsights';
import { ticketDue, ticketRemaining } from '../../utils/ticketTotals';
import { TicketCharges } from './TicketCharges';
import { TicketSummary } from './TicketSummary';
import { TicketPartsPanel } from './TicketSparePartsModal';

// التذكرة المفتوحة بالتفاصيل (التبويبات: البيانات/الحساب/المتابعة/الأدوات)
// (اتفصل من EnhancedTicketManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function TicketFullModal({ ctx }) {
  const {
    TICKET_SOURCES, TICKET_TYPES, WARRANTY_OPTIONS, WARRANTY_PERIODS, addComment, appUser, callCenters, closeEditModal, completeReminder, copyRatingLink, deleteComment, editComment, editFormData, editMainFaults, editModels, editProductSearchInput, editSelectedMainFaultId, editSelectedModelId, editSelectedProductId, editSelectedSubFaultId, editSubFaults, editingCommentId, editingCommentText, editingTicket, fullTicketView, handleAddSparePart, handleEditSelectSubFault, handleGenerateInvoice, handleRemoveSparePart, handleSearchSparePart, handleUpdateStatus, handleUpdateTicket, newComment, openEditModal, products, reminderAtInput, reminderNoteInput, saveReminder, searchingSpareParts, sendRatingWhatsApp, setEditFormData, setEditProductSearchInput, setEditSelectedMainFaultId, setEditSelectedModelId, setEditSelectedProductId, setEditSelectedSubFaultId, setEditingCommentId, setEditingCommentText, setFullTicketView, setNewComment, setReminderAtInput, setReminderNoteInput, setSelectedTicket, setShowAssignModal, setShowFullTicketModal, setSparePartResults, setSparePartSearch, setTicketTab, setTickets, showFullTicketModal, sparePartResults, sparePartSearch, systemSettings, ticketComments, ticketTab, warehouseMap,
  } = ctx;
  return (
    showFullTicketModal && fullTicketView && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] w-full max-w-5xl shadow-2xl max-h-[95vh] flex flex-col overflow-hidden">

            {editingTicket && (appUser.permissions?.editTicket || appUser.role === 'admin') ? (
              <>
            {/* ===== رأس المودال ===== */}
            <div className="relative bg-teal-600 px-6 py-5 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3 text-white">
                <div className="bg-white/15 p-2.5 rounded-xl">
                  <Edit2 size={22} />
                </div>
                <div>
                  <h3 className="font-black text-lg leading-tight">تعديل التذكرة</h3>
                  <p className="text-teal-100 text-xs font-mono mt-0.5" dir="ltr">#{editingTicket.ticketNumber}</p>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/15 text-white`}>
                  {TICKET_STATUSES.find(s => s.value === editFormData.status)?.label || editFormData.status}
                </span>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                className="bg-white/10 hover:bg-white/25 text-white p-2 rounded-xl transition-colors"
              >
                <X size={20}/>
              </button>
            </div>

            <form onSubmit={handleUpdateTicket} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-6 space-y-5 bg-slate-50 dark:bg-slate-900/40">

              {/* ===== قسم: بيانات العميل ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-teal-50/60 dark:bg-teal-900/20 border-b border-slate-100 dark:border-slate-700">
                  <User size={16} className="text-teal-600 dark:text-teal-400" />
                  <h4 className="font-black text-sm text-teal-700 dark:text-teal-300">بيانات العميل</h4>
                </div>
                <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">اسم العميل *</label>
                    <input required className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.customerName} onChange={e => setEditFormData({ ...editFormData, customerName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">رقم الهاتف *</label>
                    <input required className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold font-mono outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.customerPhone} onChange={e => setEditFormData({ ...editFormData, customerPhone: e.target.value })} dir="ltr" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">رقم ثاني</label>
                    <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold font-mono outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.secondPhone} onChange={e => setEditFormData({ ...editFormData, secondPhone: e.target.value })} dir="ltr" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">تليفون أرضي</label>
                    <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold font-mono outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.landline} onChange={e => setEditFormData({ ...editFormData, landline: e.target.value })} dir="ltr" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">البريد الإلكتروني</label>
                    <input type="email" className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.customerEmail} onChange={e => setEditFormData({ ...editFormData, customerEmail: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">العنوان</label>
                    <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.customerAddress} onChange={e => setEditFormData({ ...editFormData, customerAddress: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">المحافظة</label>
                    <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.governorate} onChange={e => setEditFormData({ ...editFormData, governorate: e.target.value })}>
                      <option value="">-- اختر --</option>
                      {EGYPT_GOVERNORATES.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">المدينة</label>
                    <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.city} onChange={e => setEditFormData({ ...editFormData, city: e.target.value })} />
                  </div>
                </div>
              </div>

              {/* ===== قسم: بيانات الجهاز والعطل ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-amber-50/60 dark:bg-amber-900/20 border-b border-slate-100 dark:border-slate-700">
                  <WrenchIcon size={16} className="text-amber-600 dark:text-amber-400" />
                  <h4 className="font-black text-sm text-amber-700 dark:text-amber-300">بيانات الجهاز والعطل</h4>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الجهاز</label>
                      <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-amber-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.device} onChange={e => setEditFormData({ ...editFormData, device: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الموديل</label>
                      <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-amber-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.deviceModel} onChange={e => setEditFormData({ ...editFormData, deviceModel: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">السيريال</label>
                      <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold font-mono outline-none focus:border-amber-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.deviceSerial} onChange={e => setEditFormData({ ...editFormData, deviceSerial: e.target.value })} />
                    </div>
                    <div>
                      {/* 🆕 كود المنتج - كان بيتعبى من شيت أكواد الأعطال بس مش ظاهر
                          في التذكرة، اختياري وقابل للتعديل اليدوي دلوقتي */}
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">كود المنتج <span className="text-slate-400 font-normal">(اختياري)</span></label>
                      <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold font-mono outline-none focus:border-amber-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.productCode || ''} onChange={e => setEditFormData({ ...editFormData, productCode: e.target.value })} />
                    </div>
                  </div>

                  {/* 🆕 اختيار أكواد الأعطال بنفس طريقة إنشاء التذكرة (قوائم مرتبطة) -
                      كانت غير موجودة خالص عند التعديل قبل كده */}
                  <div className="bg-amber-50/40 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-900/40 rounded-xl p-4 space-y-3">
                    <p className="text-xs font-bold text-amber-700 dark:text-amber-400">اختيار كود العطل (قوائم مرتبطة)</p>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">المنتج</label>
                        <input
                          className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900"
                          list="edit-products-datalist"
                          value={editProductSearchInput}
                          placeholder="اكتب اسم المنتج..."
                          onChange={e => {
                            setEditProductSearchInput(e.target.value);
                            const matched = products.find(p => p.name === e.target.value);
                            setEditSelectedModelId('');
                            setEditSelectedMainFaultId('');
                            setEditSelectedSubFaultId('');
                            setEditSelectedProductId(matched ? matched.id : '');
                          }}
                        />
                        <datalist id="edit-products-datalist">
                          {products.map(p => <option key={p.id} value={p.name} />)}
                        </datalist>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الموديل</label>
                        <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50" value={editSelectedModelId} onChange={e => {
                          setEditSelectedModelId(e.target.value);
                          setEditSelectedMainFaultId('');
                          setEditSelectedSubFaultId('');
                          const model = editModels.find(m => m.id === e.target.value);
                          if (model) setEditFormData(prev => ({ ...prev, deviceModel: model.name }));
                        }} disabled={!editSelectedProductId}>
                          <option value="">-- اختر الموديل --</option>
                          {editModels.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">كود العطل الرئيسي</label>
                        <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50" value={editSelectedMainFaultId} onChange={e => {
                          setEditSelectedMainFaultId(e.target.value);
                          setEditSelectedSubFaultId('');
                        }} disabled={!editSelectedModelId}>
                          <option value="">-- اختر الكود الرئيسي --</option>
                          {editMainFaults.map(f => <option key={f.id} value={f.id}>{f.code} - {f.description}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">كود العطل الفرعي</label>
                        <select className="w-full border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900 disabled:opacity-50" value={editSelectedSubFaultId} onChange={e => handleEditSelectSubFault(e.target.value)} disabled={!editSelectedMainFaultId}>
                          <option value="">-- اختر الكود الفرعي --</option>
                          {editSubFaults.map(f => <option key={f.id} value={f.id}>{f.code} - {f.description}</option>)}
                        </select>
                      </div>
                    </div>
                    {editFormData.mainFaultCode && (
                      <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg p-2 text-xs">
                        <span className="font-bold">الكود الحالي:</span> {editFormData.mainFaultCode} - {editFormData.subFaultCode} ({editFormData.subFaultDescription})
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">المشكلة</label>
                    <textarea rows={2} className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-amber-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 resize-none" value={editFormData.issue} onChange={e => setEditFormData({ ...editFormData, issue: e.target.value })} />
                  </div>
                </div>
              </div>

              {/* ===== قسم: قطع الغيار ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-emerald-50/60 dark:bg-emerald-900/20 border-b border-slate-100 dark:border-slate-700">
                  <Package size={16} className="text-emerald-600 dark:text-emerald-400" />
                  <h4 className="font-black text-sm text-emerald-700 dark:text-emerald-300">قطع الغيار</h4>
                </div>

                {/* 🛠️ FIX: كانت خانة البحث عن قطع غيار من المخزون (نفس
                    الموجودة في فورم إنشاء تذكرة جديدة) مش موجودة هنا خالص -
                    فورم التعديل كان فيه بس الخانات النصية القديمة تحت. */}
                <div className="p-5 border-b border-slate-100 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/20">
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">إضافة قطعة غيار من المخزون</label>
                  <div className="flex gap-2">
                    <input
                      className="flex-1 border p-2.5 rounded-xl text-sm bg-white dark:bg-slate-900"
                      placeholder="ابحث بالاسم أو السيريال..."
                      value={sparePartSearch}
                      onChange={e => setSparePartSearch(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSearchSparePart(); } }}
                    />
                    <button type="button" onClick={() => handleSearchSparePart()} className="bg-teal-600 text-white px-4 rounded-xl font-bold text-sm flex items-center gap-1 shrink-0">
                      {searchingSpareParts ? <Loader2 size={14} className="animate-spin"/> : <Search size={14}/>} بحث
                    </button>
                  </div>

                  {sparePartResults.length > 0 && (
                    <div className="mt-3 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-700 max-h-48 overflow-y-auto">
                      {sparePartResults.map(item => (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() => { handleAddSparePart(editingTicket.id, { id: item.id, serialNumber: item.serialNumber, name: item.name, quantity: 1, price: Number(item.price) || 0 }); setSparePartResults([]); setSparePartSearch(''); }}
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

                  {(editingTicket.spareParts || []).length > 0 && (
                    <div className="mt-3 space-y-2">
                      {editingTicket.spareParts.map(p => (
                        <div key={p.id} className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-sm truncate">{p.name}</p>
                            <p className="text-xs text-slate-400 font-mono">{p.serialNumber || '-'} × {p.quantity}</p>
                          </div>
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">{p.price * p.quantity} ج</span>
                          <button type="button" onClick={() => handleRemoveSparePart(editingTicket.id, p.id)} className="text-rose-500 hover:text-rose-700 shrink-0">
                            <X size={16}/>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">قطع غيار بتكلفة (يدوي)</label>
                    <textarea rows={3} className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-emerald-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 resize-none" value={editFormData.sparePartsWithCost} onChange={e => setEditFormData({...editFormData, sparePartsWithCost: e.target.value})} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">قطع غيار بدون تكلفة</label>
                    <textarea rows={3} className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-emerald-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 resize-none" value={editFormData.sparePartsWithoutCost} onChange={e => setEditFormData({...editFormData, sparePartsWithoutCost: e.target.value})} />
                  </div>
                </div>
              </div>

              {/* ===== قسم: التواريخ ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-sky-50/60 dark:bg-sky-900/20 border-b border-slate-100 dark:border-slate-700">
                  <CalendarDays size={16} className="text-sky-600 dark:text-sky-400" />
                  <h4 className="font-black text-sm text-sky-700 dark:text-sky-300">التواريخ</h4>
                </div>
                <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">تاريخ الفاتورة</label>
                    <input type="date" className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-sky-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.invoiceDate} onChange={e => setEditFormData({...editFormData, invoiceDate: e.target.value})} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">انتهاء الصيانة</label>
                      <input
                        type="date"
                        className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-sky-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                        value={editFormData.maintenanceEndDate}
                        onChange={e => setEditFormData(prev => ({
                          ...prev,
                          maintenanceEndDate: e.target.value,
                          // 🆕 لو مفيش وقت متسجل، بنسجل الوقت الفعلي الحالي تلقائيًا (قابل للتعديل)
                          maintenanceEndTime: e.target.value && !prev.maintenanceEndTime ? getCurrentTimeHHMM() : prev.maintenanceEndTime
                        }))}
                      />
                    </div>
                    <div>
                      {/* 🆕 توقيت انتهاء الصيانة - كان موجود في البيانات بس مفيش خانة إدخال ليه */}
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الوقت</label>
                      <input type="time" className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-sky-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.maintenanceEndTime} onChange={e => setEditFormData({...editFormData, maintenanceEndTime: e.target.value})} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">تسليم العميل</label>
                      <input
                        type="date"
                        className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-sky-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                        value={editFormData.deliveryDate}
                        onChange={e => setEditFormData(prev => ({
                          ...prev,
                          deliveryDate: e.target.value,
                          deliveryTime: e.target.value && !prev.deliveryTime ? getCurrentTimeHHMM() : prev.deliveryTime
                        }))}
                      />
                    </div>
                    <div>
                      {/* 🆕 توقيت تسليم العميل - كان موجود في البيانات بس مفيش خانة إدخال ليه */}
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الوقت</label>
                      <input type="time" className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-sky-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.deliveryTime} onChange={e => setEditFormData({...editFormData, deliveryTime: e.target.value})} />
                    </div>
                  </div>
                </div>
              </div>

              {/* ===== قسم: الحالة والتصنيف والتخصيص ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-purple-50/60 dark:bg-purple-900/20 border-b border-slate-100 dark:border-slate-700">
                  <Filter size={16} className="text-purple-600 dark:text-purple-400" />
                  <h4 className="font-black text-sm text-purple-700 dark:text-purple-300">الحالة والتصنيف والتخصيص</h4>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الحالة</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.status} onChange={e => setEditFormData({ ...editFormData, status: e.target.value })}>
                        {TICKET_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الأولوية</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.priority} onChange={e => setEditFormData({ ...editFormData, priority: e.target.value })}>
                        <option value="low">منخفضة</option>
                        <option value="medium">متوسطة</option>
                        <option value="high">عالية</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">التكلفة التقديرية</label>
                      <input type="number" className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.estimatedCost} onChange={e => setEditFormData({ ...editFormData, estimatedCost: Number(e.target.value) })} />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">نوع التذكرة</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.ticketType} onChange={e => setEditFormData({ ...editFormData, ticketType: e.target.value })}>
                        <option value="">-- اختر --</option>
                        {TICKET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">المصدر</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.source} onChange={e => setEditFormData({ ...editFormData, source: e.target.value })}>
                        <option value="">-- اختر --</option>
                        {TICKET_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* 🆕 حالة الضمان بقت قابلة للتعديل بعد حفظ التذكرة (كانت
                      مش موجودة كخانة إدخال في فورم التعديل خالص) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">حالة الضمان</label>
                      <select
                        className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                        value={editFormData.warrantyStatus || ''}
                        onChange={e => {
                          const newStatus = e.target.value;
                          if (newStatus === 'out_of_warranty' || newStatus === 'unidentified') {
                            setEditFormData({ ...editFormData, warrantyStatus: newStatus, warrantyPeriod: newStatus });
                          } else {
                            setEditFormData({ ...editFormData, warrantyStatus: newStatus, warrantyPeriod: editFormData.warrantyPeriod || '' });
                          }
                        }}
                      >
                        <option value="">-- اختر --</option>
                        <option value="in_warranty">داخل الضمان</option>
                        <option value="out_of_warranty">خارج الضمان</option>
                        <option value="unidentified">غير معرف</option>
                        <option value="repair_invoice">فاتورة اصلاح</option>
                      </select>
                    </div>
                    {(editFormData.warrantyStatus === 'in_warranty' || editFormData.warrantyStatus === 'repair_invoice') && (
                      <div>
                        <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">فترة الضمان</label>
                        <select
                          className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                          value={editFormData.warrantyPeriod || ''}
                          onChange={e => setEditFormData({ ...editFormData, warrantyPeriod: e.target.value })}
                        >
                          <option value="">-- اختر الفترة --</option>
                          {WARRANTY_PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الفني المختص</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.assignedTechnician} onChange={e => setEditFormData({...editFormData, assignedTechnician: e.target.value})}>
                        <option value="">-- غير محدد --</option>
                        {(systemSettings?.technicians || []).map((tech, idx) => <option key={idx} value={tech}>{tech}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">مركز الصيانة</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.assignedMaintenanceCenter} onChange={e => setEditFormData({...editFormData, assignedMaintenanceCenter: e.target.value})}>
                        <option value="">-- غير محدد --</option>
                        {(systemSettings?.maintenanceCenters || []).map(center => (
                          <option key={typeof center === 'string' ? center : center.value} value={typeof center === 'string' ? center : center.name}>
                            {typeof center === 'string' ? center : center.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الكول سنتر</label>
                      <select className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-purple-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.assignedCallCenter} onChange={e => setEditFormData({...editFormData, assignedCallCenter: e.target.value})}>
                        <option value="">-- غير محدد --</option>
                        {callCenters.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* ===== قسم: الوسوم والملاحظات ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-slate-50 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-700">
                  <Tag size={16} className="text-slate-500 dark:text-slate-400" />
                  <h4 className="font-black text-sm text-slate-600 dark:text-slate-300">الوسوم والملاحظات</h4>
                </div>
                <div className="p-5 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">الوسوم</label>
                    <input className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" value={editFormData.tags?.join(', ')} onChange={e => setEditFormData({...editFormData, tags: e.target.value.split(',').map(t => t.trim())})} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">ملاحظات</label>
                    <textarea rows={2} className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl text-sm font-bold outline-none focus:border-teal-500 transition-colors bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 resize-none" value={editFormData.notes} onChange={e => setEditFormData({...editFormData, notes: e.target.value})} />
                  </div>
                </div>
              </div>

              {/* ===== ✅ قسم Follow up Callcenter - تعديل ===== */}
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3 bg-teal-50/60 dark:bg-teal-900/20 border-b border-slate-100 dark:border-slate-700">
                  <Headphones size={16} className="text-teal-600 dark:text-teal-400" />
                  <h4 className="font-black text-sm text-teal-700 dark:text-teal-300">Follow up Callcenter</h4>
                </div>
                <div className="p-5">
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
                            name="editAccessibility"
                            value={num}
                            checked={editFormData.followUpAccessibility === num}
                            onChange={(e) => setEditFormData({
                              ...editFormData,
                              followUpAccessibility: Number(e.target.value)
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
                            name="editMaintenanceTime"
                            value={num}
                            checked={editFormData.followUpMaintenanceTime === num}
                            onChange={(e) => setEditFormData({
                              ...editFormData,
                              followUpMaintenanceTime: Number(e.target.value)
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
                            name="editCenterDealing"
                            value={num}
                            checked={editFormData.followUpCenterDealing === num}
                            onChange={(e) => setEditFormData({
                              ...editFormData,
                              followUpCenterDealing: Number(e.target.value)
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
                            name="editDeliveryProcedures"
                            value={num}
                            checked={editFormData.followUpDeliveryProcedures === num}
                            onChange={(e) => setEditFormData({
                              ...editFormData,
                              followUpDeliveryProcedures: Number(e.target.value)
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
                          name="editRepurchase"
                          value="yes"
                          checked={editFormData.followUpRepurchase === 'yes'}
                          onChange={(e) => setEditFormData({
                            ...editFormData,
                            followUpRepurchase: e.target.value
                          })}
                          className="w-4 h-4 accent-emerald-600"
                        />
                        <span className="font-bold text-emerald-600">نعم</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="editRepurchase"
                          value="no"
                          checked={editFormData.followUpRepurchase === 'no'}
                          onChange={(e) => setEditFormData({
                            ...editFormData,
                            followUpRepurchase: e.target.value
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
                      value={editFormData.followUpNotes || ''}
                      onChange={(e) => setEditFormData({
                        ...editFormData,
                        followUpNotes: e.target.value
                      })}
                      placeholder="أي ملاحظات إضافية عن تجربة العميل..."
                    />
                  </div>
                  
                  {/* من قام بالتقييم */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        من قام بالتقييم
                      </label>
                      <input
                        className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl text-sm bg-white dark:bg-slate-900"
                        value={editFormData.followUpBy || appUser.name}
                        onChange={(e) => setEditFormData({
                          ...editFormData,
                          followUpBy: e.target.value
                        })}
                        placeholder="اسم المقيم"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        تاريخ التقييم
                      </label>
                      <input
                        type="date"
                        className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl text-sm bg-white dark:bg-slate-900"
                        value={editFormData.followUpDate || ymdLocal()}
                        onChange={(e) => setEditFormData({
                          ...editFormData,
                          followUpDate: e.target.value
                        })}
                      />
                    </div>
                  </div>
                </div>
                </div>
              </div>
            </div>

            {/* ===== ✨ تذييل ثابت بأزرار الحفظ والإلغاء ===== */}
            <div className="flex gap-3 px-6 py-4 border-t border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 shrink-0">
              <button type="button" onClick={closeEditModal} className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors">
                إلغاء
              </button>
              <button type="submit" className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20">
                <Save size={18}/> حفظ التعديلات
              </button>
            </div>
            </form>
              </>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto custom-scrollbar">
            <div className="sticky top-0 bg-teal-600 p-6 rounded-t-[1.5rem] z-10 text-white">
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-white/80 text-sm font-mono">#{fullTicketView.ticketNumber}</span>
                    <StatusSelectComp value={fullTicketView.status} onChange={handleUpdateStatus} ticketId={fullTicketView.id} />
                    <PartsHoldBadge hold={fullTicketView.partsHold} />
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                      fullTicketView.priority === 'high' ? 'bg-rose-500 text-white' : 
                      fullTicketView.priority === 'medium' ? 'bg-amber-500 text-white' : 'bg-emerald-500 text-white'
                    }`}>
                      {fullTicketView.priority === 'high' ? 'عالية' : fullTicketView.priority === 'medium' ? 'متوسطة' : 'منخفضة'}
                    </span>
                  </div>
                  <h2 className="text-2xl font-black">{fullTicketView.customerName}</h2>
                </div>
                <button aria-label="نسخ لينك التذكرة" title="نسخ لينك التذكرة" onClick={() => { try { navigator.clipboard.writeText(linkTo('tickets', fullTicketView?.id)); showSuccess('اتنسخ لينك التذكرة'); } catch { /* */ } }} className="text-white/70 hover:text-white text-xs font-bold border border-white/30 rounded-lg px-2 py-1 ml-2">
                  نسخ اللينك
                </button>
                <button aria-label="إغلاق" onClick={() => setShowFullTicketModal(false)} className="text-white/70 hover:text-white">
                  <X size={24}/>
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
  {/* 🗂️ التذكرة متقسمة تبويبات بدل صفحة واحدة طويلة فيها كل حاجة */}
  <div role="tablist" className="sticky top-0 z-10 -mx-6 -mt-6 px-6 pt-4 pb-3 bg-white/95 dark:bg-slate-800/95 backdrop-blur border-b border-slate-100 dark:border-slate-700 flex flex-wrap gap-1">
    {[
      { id: 'summary', label: 'الملخص' },
      { id: 'money', label: `القطع والحساب${(fullTicketView.spareParts || []).length ? ` (${(fullTicketView.spareParts || []).length})` : ''}${fullTicketView.partsHold?.status === 'waiting' ? ' · مطلوب قطع' : ''}` },
      { id: 'follow', label: `المتابعة والتعليقات${(ticketComments || []).length ? ` (${ticketComments.length})` : ''}` },
      { id: 'info', label: 'كل البيانات' },
      { id: 'tools', label: 'أدوات' },
    ].map((t) => (
      <button key={t.id} type="button" role="tab" aria-selected={ticketTab === t.id} onClick={() => setTicketTab(t.id)}
        className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${ticketTab === t.id ? 'bg-teal-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
        {t.label}
      </button>
    ))}
  </div>
  {ticketTab === 'summary' && <TicketSummary ticket={fullTicketView} ctx={ctx} />}
  {ticketTab === 'tools' && (<>
  {/* 🧾 إيصال الاستلام + رابط التتبع + رد على رسالة العميل */}
  <TicketCustomerTools ticket={fullTicketView} systemSettings={systemSettings} warehouseMap={warehouseMap}
    onTokenCreated={(token) => setFullTicketView((p) => (p ? { ...p, trackToken: token } : p))} />
  </>)}
  {ticketTab === 'tools' && (<>
  {/* 📸 صور الجهاز + توقيع العميل + رسايل واتساب جاهزة */}
  <TicketExtras ticket={fullTicketView} appUser={appUser} systemSettings={systemSettings} />
  </>)}
  {ticketTab === 'tools' && (<>
  {/* 🏢 المركز وقطع الغيار والضمان */}
  <TicketNetworkTools ticket={fullTicketView} systemSettings={systemSettings} appUser={appUser}
    warehouses={Object.entries(warehouseMap || {}).map(([id, name]) => ({ id, name: typeof name === 'string' ? name : name?.name || id }))}
    onTicketPatched={(patch) => { setFullTicketView((p) => (p ? { ...p, ...patch } : p)); setTickets((prev) => prev.map((t) => (t.id === fullTicketView.id ? { ...t, ...patch } : t))); }} />
  </>)}
  {ticketTab === 'tools' && (<>
  {/* 🤖 المساعد الذكي: تذاكر مشابهة + اقتراح تشخيص + رسالة واتساب + ملخص */}
  <TicketAIPanel ticket={fullTicketView} systemSettings={systemSettings} />
  </>)}
  {ticketTab === 'tools' && (<>
  {/* 🧠 قاعدة المعرفة + صور التلف + مؤشرات الضمان + مزاج العميل */}
  <TicketInsights ticket={fullTicketView} systemSettings={systemSettings} appUser={appUser}
    onTicketPatched={(patch) => { setFullTicketView((p) => (p ? { ...p, ...patch } : p)); setTickets((prev) => prev.map((t) => (t.id === fullTicketView.id ? { ...t, ...patch } : t))); }} />
  </>)}
  {ticketTab === 'info' && (<>
  {/* معلومات العميل */}
  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">رقم الهاتف</label>
      <p className="font-bold font-mono" dir="ltr">{fullTicketView.customerPhone}</p>
    </div>
    {fullTicketView.secondPhone && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
        <label className="text-xs text-slate-500 block mb-1">رقم ثاني</label>
        <p className="font-bold font-mono" dir="ltr">{fullTicketView.secondPhone}</p>
      </div>
    )}
    {fullTicketView.landline && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
        <label className="text-xs text-slate-500 block mb-1">أرضي</label>
        <p className="font-bold font-mono" dir="ltr">{fullTicketView.landline}</p>
      </div>
    )}
    {fullTicketView.customerEmail && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
        <label className="text-xs text-slate-500 block mb-1">البريد</label>
        <p className="font-bold text-sm">{fullTicketView.customerEmail}</p>
      </div>
    )}
  </div>

  </>)}
  {ticketTab === 'info' && (<>
  {/* الجهاز والضمان */}
  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">الجهاز</label>
      <p className="font-bold">{fullTicketView.device || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">الموديل</label>
      <p className="font-bold">{fullTicketView.deviceModel || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">السيريال</label>
      <p className="font-bold font-mono">{fullTicketView.deviceSerial || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">الضمان</label>
      <p className="font-bold">{WARRANTY_OPTIONS.find(w => w.value === fullTicketView.warrantyStatus)?.label || '-'}</p>
    </div>
    {fullTicketView.productCode && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
        <label className="text-xs text-slate-500 block mb-1">كود المنتج</label>
        <p className="font-bold font-mono">{fullTicketView.productCode}</p>
      </div>
    )}
  </div>

  </>)}
  {ticketTab === 'info' && (<>
  {/* النوع والمصدر والفرع */}
  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">نوع التذكرة</label>
      <p className="font-bold">{TICKET_TYPES.find(t => t.value === fullTicketView.ticketType)?.label || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">المصدر</label>
      <p className="font-bold">{TICKET_SOURCES.find(s => s.value === fullTicketView.source)?.label || '-'}</p>
    </div>
  </div>

  </>)}
  {ticketTab === 'follow' && (<>
  {/* 🆕 تذكير المتابعة + توقيع التسليم + تقييم العميل */}
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
    <div className="bg-amber-50/60 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-900/40 p-3 rounded-xl space-y-2">
      <label className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1"><Bell size={13}/> تذكير متابعة</label>
      <input type="datetime-local" className="w-full border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" value={reminderAtInput} onChange={e => setReminderAtInput(e.target.value)} />
      <input className="w-full border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" placeholder="مثال: الاتصال بالعميل لتأكيد الموافقة" value={reminderNoteInput} onChange={e => setReminderNoteInput(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" onClick={saveReminder} className="flex-1 bg-amber-600 text-white py-2 rounded-lg text-xs font-bold">حفظ التذكير</button>
        {fullTicketView.reminderAt && !fullTicketView.reminderDone && (
          <button type="button" onClick={() => completeReminder(fullTicketView.id)} className="flex-1 bg-emerald-600 text-white py-2 rounded-lg text-xs font-bold">تمت المتابعة</button>
        )}
      </div>
      {fullTicketView.reminderAt && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {fullTicketView.reminderDone ? 'تمت المتابعة' : `${new Date(fullTicketView.reminderAt).toLocaleString('ar-EG-u-nu-latn')}`}
        </p>
      )}
    </div>

    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl space-y-2">
      <label className="text-xs font-bold text-slate-500 block">توقيع الاستلام</label>
      {fullTicketView.deliverySignature ? (
        <div>
          <img src={fullTicketView.deliverySignature} alt="توقيع العميل" className="w-full max-h-28 object-contain bg-white rounded-lg border" />
          <p className="text-[11px] text-slate-500 mt-1">
            {fullTicketView.deliveredToName ? `المستلم: ${fullTicketView.deliveredToName} - ` : ''}{fullTicketView.deliveredAt ? new Date(fullTicketView.deliveredAt).toLocaleString('ar-EG-u-nu-latn') : ''}
          </p>
        </div>
      ) : (
        <p className="text-xs text-slate-400">مفيش توقيع - بيتطلب تلقائيًا عند تغيير الحالة إلى "تم التسليم".</p>
      )}

      {TICKET_TERMINAL_STATUSES.includes(fullTicketView.status) && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
          <label className="text-xs font-bold text-slate-500 block mb-1">تقييم العميل</label>
          {fullTicketView.customerRating?.submittedAt ? (
            <div className="text-xs space-y-0.5">
              {[['accessibility','سهولة الوصول'],['maintenanceTime','سرعة الصيانة'],['centerDealing','التعامل'],['deliveryProcedures','التسليم']].map(([k,l]) => (
                <p key={k}>{l}: <span className="text-amber-500">{''.repeat(fullTicketView.customerRating[k] || 0)}{''.repeat(5 - (fullTicketView.customerRating[k] || 0))}</span></p>
              ))}
              {fullTicketView.customerRating.comment && <p className="text-slate-500">"{fullTicketView.customerRating.comment}"</p>}
            </div>
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={() => sendRatingWhatsApp(fullTicketView)} className="flex-1 bg-emerald-600 text-white py-2 rounded-lg text-xs font-bold">إرسال واتساب</button>
              <button type="button" onClick={() => copyRatingLink(fullTicketView)} className="flex-1 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 py-2 rounded-lg text-xs font-bold">نسخ الرابط</button>
            </div>
          )}
        </div>
      )}
    </div>
  </div>

  </>)}
  {ticketTab === 'info' && (<>
  {/* العنوان والمشكلة */}
  {fullTicketView.customerAddress && (
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">العنوان</label>
      <p className="font-bold">{fullTicketView.customerAddress}</p>
    </div>
  )}
  
  <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
    <label className="text-xs text-slate-500 block mb-1">المشكلة</label>
    <p className="font-bold">{fullTicketView.issue || '-'}</p>
  </div>

  </>)}
  {ticketTab === 'info' && (<>
  {/* 🆕 أكواد الأعطال (الأساسي + الإضافية لو موجودة) */}
  {(fullTicketView.mainFaultCode || (fullTicketView.additionalFaults || []).length > 0) && (
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-2">أكواد الأعطال</label>
      <div className="space-y-1.5">
        {fullTicketView.mainFaultCode && (
          <div className="text-sm font-bold bg-teal-50 dark:bg-teal-900/20 border border-teal-200 dark:border-teal-800 rounded-lg p-2">
            {fullTicketView.mainFaultCode} - {fullTicketView.subFaultCode} ({fullTicketView.subFaultDescription})
          </div>
        )}
        {(fullTicketView.additionalFaults || []).map((f, idx) => (
          <div key={idx} className="text-sm font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2">
            {f.mainFaultCode} - {f.subFaultCode} ({f.subFaultDescription})
          </div>
        ))}
      </div>
    </div>
  )}

  </>)}
  {ticketTab === 'money' && (<>
  {/* 📦 قطع غيار مطلوبة من المخزن الرئيسي */}
  <PartsHoldBanner hold={fullTicketView.partsHold} />
  {/* 🧩 القطع (المركّبة + المطلوبة) وإضافة قطعة وتسجيل دفعة — جوه التذكرة بدل مودال تاني فوقها */}
  <TicketPartsPanel ctx={ctx} ticket={fullTicketView} />

  </>)}
  {ticketTab === 'info' && (<>
  {/* المسؤولون */}
  <div className="grid grid-cols-3 gap-3">
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">الفني</label>
      <p className="font-bold">{fullTicketView.assignedTechnician || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">مركز الصيانة</label>
      <p className="font-bold">{fullTicketView.assignedMaintenanceCenter || '-'}</p>
    </div>
    <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
      <label className="text-xs text-slate-500 block mb-1">الكول سنتر</label>
      <p className="font-bold">{fullTicketView.assignedCallCenter || '-'}</p>
    </div>
  </div>

  </>)}
  {ticketTab === 'money' && (<>
  {/* المبالغ */}
  <div className="grid grid-cols-3 gap-3 text-center">
    <div className="bg-teal-50 dark:bg-teal-900/30 p-3 rounded-xl">
      <label className="text-xs block mb-1">الإجمالي للعميل</label>
      <p className="font-black text-lg">{(ticketDue(fullTicketView) || Number(fullTicketView.estimatedCost) || 0).toLocaleString('en-US')} ج</p>
    </div>
    <div className="bg-emerald-50 dark:bg-emerald-900/30 p-3 rounded-xl">
      <label className="text-xs block mb-1">المدفوع</label>
      <p className="font-black text-lg">{(Number(fullTicketView.totalPaid) || 0).toLocaleString('en-US')} ج</p>
    </div>
    <div className="bg-amber-50 dark:bg-amber-900/30 p-3 rounded-xl">
      <label className="text-xs block mb-1">المتبقي</label>
      <p className="font-black text-lg">{ticketRemaining(fullTicketView).toLocaleString('en-US')} ج</p>
    </div>
  </div>

  </>)}
  {ticketTab === 'money' && (<>
  {/* 🧾 حساب العميل: فك وتركيب + ضريبة = الإجمالي */}
  <TicketCharges
    ticket={fullTicketView}
    systemSettings={systemSettings || {}}
    appUser={appUser}
    onSaved={(patch) => setFullTicketView((prev) => (prev ? { ...prev, ...patch } : prev))}
  />

  </>)}
  {ticketTab === 'money' && (<>
  {/* قطع غيار */}
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
    {fullTicketView.sparePartsWithCost && (
      <div className="bg-amber-50 dark:bg-amber-900/30 p-3 rounded-xl border border-amber-200 dark:border-amber-800">
        <label className="text-xs text-amber-600 dark:text-amber-400 block mb-1 font-bold">قطع غيار بتكلفة</label>
        <p className="text-sm whitespace-pre-wrap font-bold">{fullTicketView.sparePartsWithCost}</p>
      </div>
    )}
    {fullTicketView.sparePartsWithoutCost && (
      <div className="bg-green-50 dark:bg-green-900/30 p-3 rounded-xl border border-green-200 dark:border-green-800">
        <label className="text-xs text-green-600 dark:text-green-400 block mb-1 font-bold">قطع غيار بدون تكلفة</label>
        <p className="text-sm whitespace-pre-wrap font-bold">{fullTicketView.sparePartsWithoutCost}</p>
      </div>
    )}
  </div>

  </>)}
  {ticketTab === 'info' && (<>
  {/* التواريخ */}
  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
    {fullTicketView.invoiceDate && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
        <label className="text-xs text-slate-500 block mb-1 font-bold">تاريخ الفاتورة</label>
        <p className="font-bold">{formatDateOnly(fullTicketView.invoiceDate)}</p>
      </div>
    )}
    {(fullTicketView.maintenanceEndDate || fullTicketView.maintenanceEndTime) && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
        <label className="text-xs text-slate-500 block mb-1 font-bold">توقيت انتهاء الصيانة</label>
        <p className="font-bold">
          {fullTicketView.maintenanceEndDate ? formatDateOnly(fullTicketView.maintenanceEndDate) : '-'}
          {fullTicketView.maintenanceEndTime ? ` - ${fullTicketView.maintenanceEndTime}` : ''}
        </p>
      </div>
    )}
    {(fullTicketView.deliveryDate || fullTicketView.deliveryTime) && (
      <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
        <label className="text-xs text-slate-500 block mb-1 font-bold">توقيت تسليم العميل</label>
        <p className="font-bold">
          {fullTicketView.deliveryDate ? formatDateOnly(fullTicketView.deliveryDate) : '-'}
          {fullTicketView.deliveryTime ? ` - ${fullTicketView.deliveryTime}` : ''}
        </p>
      </div>
    )}
  </div>

  </>)}
  {ticketTab === 'follow' && (<>
  {/* ===== ✅ قسم Follow up Callcenter - عرض ===== */}
  {(fullTicketView.followUp?.accessibility > 0 || 
    fullTicketView.followUp?.maintenanceTime > 0 || 
    fullTicketView.followUp?.centerDealing > 0 || 
    fullTicketView.followUp?.deliveryProcedures > 0 || 
    fullTicketView.followUp?.repurchase) && (
    
    <div className="border-t-2 border-teal-200 dark:border-teal-800 pt-4 mt-4">
      <h4 className="font-black text-lg text-teal-700 dark:text-teal-300 mb-4 flex items-center gap-2">
        <Headphones size={20} className="text-teal-600" />
        تقييم خدمة العملاء (Follow up)
      </h4>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* السؤال 1 */}
        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">سهولة الوصول الى الشركة</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
              {fullTicketView.followUp?.accessibility || 0}
            </span>
            <span className="text-sm text-slate-500">/ 10</span>
            <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full ml-2">
              <div 
                className="h-2 bg-teal-600 rounded-full transition-all"
                style={{ width: `${((fullTicketView.followUp?.accessibility || 0) / 10) * 100}%` }}
              />
            </div>
          </div>
        </div>
        
        {/* السؤال 2 */}
        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">تقييم وقت الصيانة</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
              {fullTicketView.followUp?.maintenanceTime || 0}
            </span>
            <span className="text-sm text-slate-500">/ 10</span>
            <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full ml-2">
              <div 
                className="h-2 bg-teal-600 rounded-full transition-all"
                style={{ width: `${((fullTicketView.followUp?.maintenanceTime || 0) / 10) * 100}%` }}
              />
            </div>
          </div>
        </div>
        
        {/* السؤال 3 */}
        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">التعامل داخل مركز الصيانة</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
              {fullTicketView.followUp?.centerDealing || 0}
            </span>
            <span className="text-sm text-slate-500">/ 10</span>
            <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full ml-2">
              <div 
                className="h-2 bg-teal-600 rounded-full transition-all"
                style={{ width: `${((fullTicketView.followUp?.centerDealing || 0) / 10) * 100}%` }}
              />
            </div>
          </div>
        </div>
        
        {/* السؤال 4 */}
        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">سهولة اجراءات التسليم والاستلام</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
              {fullTicketView.followUp?.deliveryProcedures || 0}
            </span>
            <span className="text-sm text-slate-500">/ 10</span>
            <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full ml-2">
              <div 
                className="h-2 bg-teal-600 rounded-full transition-all"
                style={{ width: `${((fullTicketView.followUp?.deliveryProcedures || 0) / 10) * 100}%` }}
              />
            </div>
          </div>
        </div>
        
        {/* السؤال 5 */}
        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl md:col-span-2">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">شراء منتجات نوفال مرة أخرى</p>
          <div className="flex items-center gap-4">
            <span className={`text-xl font-black ${fullTicketView.followUp?.repurchase === 'yes' ? 'text-emerald-600' : 'text-rose-600'}`}>
              {fullTicketView.followUp?.repurchase === 'yes' ? 'نعم' : 
               fullTicketView.followUp?.repurchase === 'no' ? 'لا' : 'لم يتم التقييم'}
            </span>
          </div>
        </div>
        
        {/* ملاحظات */}
        {fullTicketView.followUpNotes && (
          <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl md:col-span-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">ملاحظات التقييم</p>
            <p className="font-bold text-sm">{fullTicketView.followUpNotes}</p>
          </div>
        )}
        
        {/* معلومات التقييم */}
        {(fullTicketView.followUpBy || fullTicketView.followUpDate) && (
          <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl md:col-span-2">
            <div className="flex flex-wrap gap-4 text-xs text-slate-500">
              {fullTicketView.followUpBy && (
                <p>تم التقييم بواسطة: <span className="font-bold text-slate-700">{fullTicketView.followUpBy}</span></p>
              )}
              {fullTicketView.followUpDate && (
                <p>تاريخ التقييم: <span className="font-bold text-slate-700">{formatDate(fullTicketView.followUpDate)}</span></p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )}

  </>)}
  {ticketTab === 'info' && (<>
  {/* 🆕 الملاحظات العامة - كانت موجودة بس مش ظاهرة إلا لو فتحت وضع التعديل */}
  {fullTicketView.notes && (
    <div className="border rounded-xl p-4 bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800">
      <h3 className="font-bold mb-2 flex items-center gap-2 text-amber-800 dark:text-amber-300">
        <FileTextIcon size={18}/> ملاحظات
      </h3>
      <p className="text-sm whitespace-pre-wrap">{fullTicketView.notes}</p>
    </div>
  )}

  </>)}
  {ticketTab === 'follow' && (<>
  {/* التعليقات */}
  <div className="border rounded-xl p-4">
    <h3 className="font-bold mb-3 flex items-center gap-2">
      <MessageSquare size={18} className="text-teal-600"/> التعليقات ({ticketComments.length})
    </h3>
    <div className="space-y-3 mb-4 max-h-60 overflow-y-auto">
      {ticketComments.map(comment => (
        <div key={comment.id} className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-lg">
          {editingCommentId === comment.id ? (
            <div className="flex gap-2">
              <input className="flex-1 border p-2 rounded-lg text-sm" value={editingCommentText} onChange={e => setEditingCommentText(e.target.value)} />
              <button onClick={() => editComment(comment.id)} className="px-3 py-1 bg-teal-600 text-white rounded text-xs">حفظ</button>
              <button onClick={() => { setEditingCommentId(null); setEditingCommentText(''); }} className="px-3 py-1 bg-slate-200 rounded text-xs">إلغاء</button>
            </div>
          ) : (
            <div>
              <p className="text-sm">{comment.text}</p>
              <div className="flex justify-between items-center mt-2">
                <div>
                  <span className="text-xs text-slate-500">{comment.createdBy}</span>
                  <span className="text-xs text-slate-400 mx-2">•</span>
                  <span className="text-xs text-slate-400">{new Date(comment.createdAt).toLocaleString('ar-EG-u-nu-latn')}</span>
                  {comment.editedAt && <span className="text-xs text-amber-500 mr-2">(معدل)</span>}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => { setEditingCommentId(comment.id); setEditingCommentText(comment.text); }} className="text-xs text-teal-500">تعديل</button>
                  <button onClick={() => deleteComment(comment.id)} className="text-xs text-rose-500">حذف</button>
                </div>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
    <div className="flex gap-2">
      <input className="flex-1 border p-2 rounded-lg text-sm" placeholder="أضف تعليقاً..." value={newComment} onChange={e => setNewComment(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addComment(); }} />
      <button onClick={addComment} className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm font-bold">إضافة</button>
    </div>
  </div>

  </>)}
  {ticketTab === 'money' && (<>
  {/* ✨ ميزة جديدة: عرض الفاتورة المرتبطة بالتذكرة (لو موجودة) */}
  {fullTicketView.linkedInvoiceNumber && (
    <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3 flex items-center gap-2">
      <LinkIcon size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0"/>
      <span className="text-emerald-700 dark:text-emerald-300 text-sm font-bold">
        مرتبطة بالفاتورة #{fullTicketView.linkedInvoiceNumber}
      </span>
    </div>
  )}

  </>)}
  <div className="text-xs text-slate-400 space-y-1 border-t pt-4">
    <p>تاريخ الإنشاء: {formatDate(fullTicketView.createdAt)}</p>
    <p>آخر تحديث: {formatDate(fullTicketView.updatedAt)}</p>
    <p>تم الإنشاء بواسطة: {fullTicketView.createdByName}</p>
    <p>المركز: {warehouseMap?.[fullTicketView.assignedCenter] || fullTicketView.assignedCenter}</p>
  </div>

  {/* أزرار الإجراءات — ثابتة تحت (قبل كده كانت في آخر الصفحة بعد كل التفاصيل) */}
  <div className="sticky bottom-0 z-10 -mx-6 -mb-6 px-6 py-3 bg-white/95 dark:bg-slate-800/95 backdrop-blur flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-700">
    <button onClick={() => { setSelectedTicket(fullTicketView); setShowAssignModal(true); }} className="px-4 py-2 bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-lg text-sm font-bold">
      <Users size={14} className="inline ml-1"/> تعيين مسؤولين
    </button>
    {/* 🛠️ FIX (باگ حقيقي): مودال قطع الغيار كان موجود بالكامل في الكود
        (جدول + بحث + إضافة) بس مفيش أي زرار في كل الملف بيفتحه خالص -
        يعني الميزة كانت موجودة تقنيًا لكن مستحيل توصلها من الواجهة. */}
    <button onClick={() => setTicketTab('money')} className="px-4 py-2 bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 rounded-lg text-sm font-bold">
      <Package size={14} className="inline ml-1"/> قطع الغيار {(fullTicketView.spareParts || []).length > 0 && `(${fullTicketView.spareParts.length})`}
    </button>
    <button onClick={() => openEditModal(fullTicketView)} className="px-4 py-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-lg text-sm font-bold">
      <Edit size={14} className="inline ml-1"/> تعديل التذكرة
    </button>
    <button onClick={() => handleGenerateInvoice(fullTicketView)} className="px-4 py-2 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg text-sm font-bold">
      <Receipt size={14} className="inline ml-1"/> {fullTicketView.linkedInvoiceNumber ? 'إنشاء فاتورة أخرى' : 'إنشاء فاتورة'}
    </button>
    <button onClick={() => window.print()} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-sm font-bold">
      <Printer size={14} className="inline ml-1"/> طباعة
    </button>
    <button onClick={() => setShowFullTicketModal(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-sm font-bold">
      إغلاق
    </button>
  </div>

</div>
                </div>
              </>
            )}
          </div>
        </div>
      )
  );
}
