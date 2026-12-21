import React from 'react';
import { formatDate } from '../../utils/format';
import { Award, Edit, MapPin, Users, HardHat, Wrench, Headphones, MessageSquare } from 'lucide-react';
import { CustomerNewInvoiceTab } from './CustomerNewInvoiceTab';
import { txAmount } from '../../utils/money';
import { TicketCard } from '../tickets/TicketCard';
import { AdvancedCharts } from '../common/AdvancedCharts';

// تبويب بيانات العميل
// (اتفصل من CustomerProfileView.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function CustomerInfoTab({ ctx }) {
  const {
    activeTab, calculations, callCenters, cart, customer, editedData, editingCustomer, handleCheckout, handleSearchItem, handleTicketStatusChange, handleUpdateCustomer, history, invoice, maintenanceCenters, openEditCustomerTicket, search, setCart, setEditedData, setEditingCustomer, setInvoice, setSearch, setViewingCustomerTicket, stats, systemSettings, technicians, tickets,
  } = ctx;
  return (
    <div className="p-6 flex-1 overflow-y-auto custom-scrollbar">
              {activeTab === 'info' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl">
                      <p className="text-xs text-teal-600 dark:text-teal-400 mb-1">إجمالي المشتريات</p>
                      <p className="text-xl font-black text-teal-800 dark:text-teal-300">{stats.totalSpent.toLocaleString('en-US')} ج</p>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-900/30 p-4 rounded-xl">
                      <p className="text-xs text-emerald-600 dark:text-emerald-400 mb-1">متوسط الفاتورة</p>
                      <p className="text-xl font-black text-emerald-800 dark:text-emerald-300">{stats.avgTicket.toLocaleString('en-US')} ج</p>
                    </div>
                    <div className="bg-purple-50 dark:bg-purple-900/30 p-4 rounded-xl">
                      <p className="text-xs text-purple-600 dark:text-purple-400 mb-1">آخر زيارة</p>
                      <p className="text-base font-black text-purple-800 dark:text-purple-300">{formatDate(stats.lastVisit)}</p>
                    </div>
                    <div className="bg-amber-50 dark:bg-amber-900/30 p-4 rounded-xl">
                      <p className="text-xs text-amber-600 dark:text-amber-400 mb-1">عدد التذاكر</p>
                      <p className="text-xl font-black text-amber-800 dark:text-amber-300">{stats.totalTickets}</p>
                    </div>
                  </div>
                  
                  {stats.favoriteProducts.length > 0 && (
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                      <h3 className="font-bold mb-3 flex items-center gap-2">
                        <Award size={16} className="text-amber-500"/> المنتجات المفضلة
                      </h3>
                      <div className="space-y-2">
                        {stats.favoriteProducts.map((p, idx) => (
                          <div key={idx} className="flex justify-between items-center">
                            <span className="text-sm">{p.name}</span>
                            <span className="text-xs font-bold text-teal-600 dark:text-teal-400">تم شراؤها {p.count} مرة</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {editingCustomer ? (
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                      <h3 className="font-bold mb-3 flex items-center gap-2"><Edit size={16}/> تعديل البيانات</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.name}
                          onChange={e => setEditedData({...editedData, name: e.target.value})}
                          placeholder="الاسم"
                        />
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.phone}
                          onChange={e => setEditedData({...editedData, phone: e.target.value})}
                          placeholder="الهاتف"
                        />
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.email || ''}
                          onChange={e => setEditedData({...editedData, email: e.target.value})}
                          placeholder="البريد الإلكتروني"
                        />
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.governorate || ''}
                          onChange={e => setEditedData({...editedData, governorate: e.target.value})}
                          placeholder="المحافظة"
                        />
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.city || ''}
                          onChange={e => setEditedData({...editedData, city: e.target.value})}
                          placeholder="المدينة"
                        />
                        <input
                          className="border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.address || ''}
                          onChange={e => setEditedData({...editedData, address: e.target.value})}
                          placeholder="العنوان"
                        />
                        <input
                          className="col-span-2 border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={(editedData.tags || []).join(', ')}
                          onChange={e => setEditedData({...editedData, tags: e.target.value.split(',').map(t => t.trim())})}
                          placeholder="الوسوم (مفصولة بفواصل)"
                        />
                        <textarea
                          className="col-span-2 border border-slate-200 dark:border-slate-700 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                          value={editedData.notes || ''}
                          onChange={e => setEditedData({...editedData, notes: e.target.value})}
                          placeholder="ملاحظات"
                          rows={2}
                        />
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button
                          onClick={handleUpdateCustomer}
                          className="flex-1 bg-teal-600 text-white py-2 rounded-lg font-bold text-sm hover:bg-teal-700"
                        >
                          حفظ التعديلات
                        </button>
                        <button
                          onClick={() => {
                            setEditingCustomer(false);
                            setEditedData(customer);
                          }}
                          className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-2 rounded-lg font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-600"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                        <h3 className="font-bold mb-3 flex items-center gap-2"><MapPin size={16}/> العنوان</h3>
                        <p className="text-sm">{customer.governorate || 'غير محدد'} {customer.city && `- ${customer.city}`}</p>
                        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{customer.address || 'مفيش عنوان مفصل'}</p>
                      </div>
                      
                      {(customer.assignedTechnician || customer.assignedMaintenanceCenter || customer.assignedCallCenter) && (
                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                          <h3 className="font-bold mb-3 flex items-center gap-2"><Users size={16}/> المسؤولون</h3>
                          <div className="space-y-2">
                            {customer.assignedTechnician && (
                              <div className="flex items-center gap-2">
                                <HardHat size={14} className="text-amber-600 dark:text-amber-400"/>
                                <span className="text-sm">الفني: {technicians.find(t => t.id === customer.assignedTechnician)?.name || customer.assignedTechnician}</span>
                              </div>
                            )}
                            {customer.assignedMaintenanceCenter && (
                              <div className="flex items-center gap-2">
                                <Wrench size={14} className="text-orange-600 dark:text-orange-400"/>
                                <span className="text-sm">مركز الصيانة: {maintenanceCenters.find(m => m.id === customer.assignedMaintenanceCenter)?.name || customer.assignedMaintenanceCenter}</span>
                              </div>
                            )}
                            {customer.assignedCallCenter && (
                              <div className="flex items-center gap-2">
                                <Headphones size={14} className="text-cyan-600 dark:text-cyan-400"/>
                                <span className="text-sm">الكول سنتر: {callCenters.find(c => c.id === customer.assignedCallCenter)?.name || customer.assignedCallCenter}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                      
                      {customer.notes && (
                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                          <h3 className="font-bold mb-2">ملاحظات</h3>
                          <p className="text-sm text-slate-600 dark:text-slate-400">{customer.notes}</p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* تبويب فاتورة جديدة من ملف العميل */}
      <CustomerNewInvoiceTab ctx={{ activeTab, calculations, cart, handleCheckout, handleSearchItem, invoice, search, setCart, setInvoice, setSearch, systemSettings }} />

              {activeTab === 'history' && (
                 <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
                    <table className="w-full text-right text-xs">
                       <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 border-b">
                          <tr>
                            <th className="p-4">رقم الفاتورة</th>
                            <th className="p-4">المنتجات</th>
                            <th className="p-4 text-center">الفني</th>
                            <th className="p-4 text-center">الصافي</th>
                            <th className="p-4">طريقة الدفع</th>
                            <th className="p-4">التاريخ</th>
                            <th className="p-4">ملاحظات</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-slate-100 dark:divide-slate-700 font-medium">
                          {history.length === 0 ? 
                            <tr><td colSpan={7} className="p-10 text-center text-slate-400">مفيش فواتير سابقة</td></tr> :
                             history.map(t => (
                                <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                                   <td className="p-4 font-mono font-black text-teal-600 dark:text-teal-400">{t.invoiceNumber || t.id.slice(0,6)}</td>
                                   <td className="p-4 font-bold text-slate-800 dark:text-white leading-relaxed max-w-xs">
                                     {t.itemName}
                                     {t.serialNumber && <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-1">{t.serialNumber}</p>}
                                   </td>
                                   <td className="p-4 text-center font-bold text-slate-600 dark:text-slate-400">{t.technicianName || '-'}</td>
                                   <td className="p-4 text-center font-black text-emerald-600 dark:text-emerald-400">{txAmount(t).toLocaleString('en-US')} ج</td>
                                   <td className="p-4 text-center text-slate-600 dark:text-slate-400">
                                     {t.paymentMethod === 'cash' ? 'نقداً' : 
                                      t.paymentMethod === 'card' ? 'بطاقة' : 
                                      t.paymentMethod === 'transfer' ? 'تحويل' : '-'}
                                   </td>
                                   <td className="p-4 text-slate-500 dark:text-slate-400 text-[11px]">{formatDate(t.timestamp)}</td>
                                   <td className="p-4 text-slate-400 text-[11px] max-w-[100px] truncate">{t.notes || '-'}</td>
                                </tr>
                             ))
                          }
                       </tbody>
                    </table>
                 </div>
              )}

              {activeTab === 'tickets' && (
                 <div className="space-y-4">
                    {tickets.length === 0 ? (
                      <div className="text-center p-8 text-slate-400">
                        <MessageSquare size={48} className="mx-auto mb-3 opacity-20"/>
                        <p>مفيش تذاكر صيانة لهذا العميل</p>
                      </div>
                    ) : (
                      tickets.map(ticket => (
                        <TicketCard
                          key={ticket.id}
                          ticket={ticket}
                          systemSettings={systemSettings}
                          onStatusChange={handleTicketStatusChange}
                          onView={(t) => setViewingCustomerTicket(t)}
                          onEdit={(t) => openEditCustomerTicket(t)}
                        />
                      ))
                    )}
                 </div>
              )}

              {activeTab === 'analytics' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                      <h3 className="font-bold mb-3">تحليل المشتريات</h3>
                      <AdvancedCharts 
                        data={history.map(h => ({
                          name: formatDate(h.timestamp).split(' ')[0],
                          value: txAmount(h)
                        })).slice(0, 10)}
                        type="line"
                        height={200}
                      />
                    </div>
                    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                      <h3 className="font-bold mb-3">توزيع المشتريات</h3>
                      <AdvancedCharts 
                        data={[
                          { name: 'نقداً', value: history.filter(h => h.paymentMethod === 'cash').length },
                          { name: 'بطاقة', value: history.filter(h => h.paymentMethod === 'card').length },
                          { name: 'تحويل', value: history.filter(h => h.paymentMethod === 'transfer').length }
                        ]}
                        type="pie"
                        height={200}
                      />
                    </div>
                  </div>
                </div>
              )}
          </div>
  );
}
