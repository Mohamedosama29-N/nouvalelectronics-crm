import React from 'react';
import { User, Loader2, UserPlus, Phone, CheckCircle, Image as ImageIcon } from 'lucide-react';
import { AnimatedNumber } from '../common/AnimatedNumber';

// لوحة الفاتورة والدفع
// (اتفصل من POSManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function POSCheckoutPanel({ ctx }) {
  const {
    amountPaidNow, calculations, cart, customerSuggestions, foundItem, handleGenerateQR, handleProcessPayment, handleSelectCustomer, invoice, isPartialPayment, recentCustomers, searchingCustomers, setAmountPaidNow, setInvoice, setIsPartialPayment, setShowCustomerModal, setShowCustomerSuggestions, showCustomerSuggestions, systemSettings,
  } = ctx;
  return (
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
                          <div className="px-3 py-1.5 text-[11px] text-slate-400 border-b border-slate-100 dark:border-slate-700">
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
                      className="text-[11px] bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 px-2 py-1 rounded-md hover:bg-teal-100 dark:hover:bg-teal-900/50 hover:text-teal-700 dark:hover:text-teal-300"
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
                    متبقي: {Math.max(0, calculations.finalTotal - (Number(amountPaidNow) || 0)).toLocaleString('en-US')} ج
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
  );
}
