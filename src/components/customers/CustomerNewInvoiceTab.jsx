import React from 'react';
import { Search, Trash2, Printer } from 'lucide-react';

// تبويب فاتورة جديدة من ملف العميل
// (اتفصل من CustomerProfileView.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function CustomerNewInvoiceTab({ ctx }) {
  const {
    activeTab, calculations, cart, handleCheckout, handleSearchItem, invoice, search, setCart, setInvoice, setSearch, systemSettings,
  } = ctx;
  return (
    activeTab === 'new_invoice' && (
                 <div className="space-y-6">
                    <form onSubmit={handleSearchItem} className="flex gap-3 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                       <input 
                         className="flex-1 border-none bg-transparent p-2 outline-none text-lg font-mono text-center tracking-widest text-slate-700 dark:text-slate-300" 
                         placeholder="مرر باركود المنتج..." 
                         value={search} 
                         onChange={e=>setSearch(e.target.value)} 
                         autoFocus 
                       />
                       <button 
                         type="submit" 
                         className="bg-teal-600 text-white px-6 rounded-lg font-bold text-sm shadow-sm hover:bg-teal-700 transition-colors flex items-center gap-2"
                       >
                         <Search size={18}/> بحث
                       </button>
                    </form>

                    {cart.length > 0 && (
                       <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
                          <table className="w-full text-right text-xs">
                             <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b font-bold">
                               <tr>
                                 <th className="p-3">الصنف</th>
                                 <th className="p-3 text-center">الكمية</th>
                                 <th className="p-3 text-center">السعر</th>
                                 <th className="p-3 text-center">الإجمالي</th>
                                 <th className="p-3 text-center">إزالة</th>
                               </tr>
                             </thead>
                             <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {cart.map((item, idx) => (
                                   <tr key={idx} className="bg-white dark:bg-slate-800">
                                      <td className="p-3 font-bold text-slate-800 dark:text-white">
                                        {item.name} <br/>
                                        <span className="text-[11px] text-slate-400 font-mono mt-0.5 inline-block">{item.serialNumber}</span>
                                      </td>
                                      <td className="p-3 text-center font-bold text-slate-600 dark:text-slate-400">1</td>
                                      <td className="p-3 text-center font-black text-teal-600 dark:text-teal-400">{item.price * item.quantity} ج</td>
                                      <td className="p-3 text-center font-black text-emerald-600 dark:text-emerald-400">{item.price * item.quantity} ج</td>
                                      <td className="p-3 text-center">
                                        <button 
                                          onClick={() => setCart(cart.filter(i => i !== item))} 
                                          className="text-rose-500 p-1.5 bg-rose-50 dark:bg-rose-900/30 rounded hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                                        >
                                          <Trash2 size={16}/>
                                        </button>
                                      </td>
                                   </tr>
                                ))}
                             </tbody>
                          </table>
                       </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-700">
                        <div>
                           <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الفني</label>
                           <select 
                             className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none font-bold text-sm bg-white dark:bg-slate-900" 
                             value={invoice.technicianName} 
                             onChange={e=>setInvoice({...invoice, technicianName: e.target.value})}
                           >
                              <option value="">-- بدون فني --</option>
                              {(systemSettings.technicians || []).map((t, idx) => <option key={idx} value={t}>{t}</option>)}
                           </select>
                        </div>
                        <div>
                           <label className="block text-[11px] font-bold text-teal-900 dark:text-teal-300 mb-1">الخصم</label>
                           <div className="flex bg-white dark:bg-slate-900 rounded-xl border border-teal-100 dark:border-teal-800 overflow-hidden">
                              <input 
                                type="number" 
                                className="flex-1 p-2.5 outline-none font-bold text-center text-rose-600 dark:text-rose-400 text-sm bg-transparent" 
                                value={invoice.discount} 
                                onChange={e=>setInvoice({...invoice, discount: e.target.value})} 
                                min="0" 
                                max={invoice.discountType === 'percent' ? 100 : undefined}
                              />
                              <select 
                                className="bg-slate-50 dark:bg-slate-800 px-3 font-bold text-xs border-r border-slate-100 dark:border-slate-700 outline-none" 
                                value={invoice.discountType} 
                                onChange={e=>setInvoice({...invoice, discountType: e.target.value})}
                              >
                                 <option value="value">ج.م</option>
                                 <option value="percent">%</option>
                              </select>
                           </div>
                        </div>
                        <div>
                           <label className="block text-[11px] font-bold text-teal-900 dark:text-teal-300 mb-1">الرسوم</label>
                           <select 
                             className="w-full p-2.5 border border-teal-100 dark:border-teal-800 rounded-xl bg-white dark:bg-slate-900 font-bold text-xs outline-none focus:border-teal-500" 
                             value={invoice.installationFeeId} 
                             onChange={e=>setInvoice({...invoice, installationFeeId: e.target.value})}
                           >
                              <option value="">بدون رسوم</option>
                              {(systemSettings.installationFees || []).map(f => <option key={f.id} value={f.id}>{f.label} (+{f.value} ج)</option>)}
                           </select>
                        </div>
                        <div>
                           <label className="block text-[11px] font-bold text-teal-900 dark:text-teal-300 mb-1">طريقة الدفع</label>
                           <select 
                             className="w-full p-2.5 border border-teal-100 dark:border-teal-800 rounded-xl bg-white dark:bg-slate-900 font-bold text-xs outline-none focus:border-teal-500" 
                             value={invoice.paymentMethod}
                             onChange={e => setInvoice({...invoice, paymentMethod: e.target.value})}
                           >
                              <option value="cash">نقداً</option>
                              <option value="card">بطاقة</option>
                              <option value="transfer">تحويل بنكي</option>
                           </select>
                        </div>
                        <div className="md:col-span-4">
                           <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">ملاحظات</label>
                           <input
                             className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none text-sm bg-white dark:bg-slate-900"
                             value={invoice.notes}
                             onChange={e => setInvoice({...invoice, notes: e.target.value})}
                             placeholder="أي ملاحظات إضافية..."
                           />
                        </div>
                    </div>

                    <div className="bg-emerald-900 text-white p-6 rounded-2xl shadow-lg flex flex-col md:flex-row justify-between items-center border-t-4 border-emerald-500 gap-4">
                       <div className="text-right text-xs font-bold text-emerald-100/70 flex flex-wrap gap-4 w-full md:w-auto">
                          <p>المجموع: <span className="text-white text-sm">{calculations.subtotal}</span></p>
                          {calculations.servicesAmount > 0 && <p>خدمات: <span className="text-white text-sm">{calculations.servicesAmount}</span></p>}
                          {calculations.discountAmount > 0 && 
                            <p className="text-rose-300">الخصم: <span>-{calculations.discountAmount.toFixed(1)}</span></p>
                          }
                          <p>الضريبة: <span className="text-white">+{calculations.taxAmount.toFixed(1)}</span></p>
                          {calculations.installAmount > 0 && 
                            <p>رسوم: <span className="text-white">+{calculations.installAmount}</span></p>
                          }
                       </div>
                       <div className="text-center md:text-left w-full md:w-auto">
                          <p className="text-[11px] text-emerald-300 mb-0.5">الصافي للدفع</p>
                          <span className="text-4xl font-black text-emerald-400 tracking-tighter">
                            {calculations.finalTotal.toLocaleString('en-US')} <span className="text-sm font-normal">ج.م</span>
                          </span>
                       </div>
                    </div>

                    <button 
                      onClick={handleCheckout} 
                      className="w-full bg-emerald-500 text-white py-4 rounded-xl font-bold text-lg shadow-md hover:bg-emerald-600 transition-colors flex justify-center items-center gap-2"
                      disabled={cart.length === 0}
                    >
                       <Printer size={24}/> إتمام العملية
                    </button>
                 </div>
              )
  );
}
