import React from 'react';
import { AlertTriangle, Clock, Ban, BellRing, Check, Truck, KeyRound, PackageCheck, X, Loader2 } from 'lucide-react';
import { waitingAge } from '../../utils/partsRequest';
import { formatDate } from '../../utils/format';

// تبويب الطلبات الجارية (الملخص + الفلاتر + الجدول)
// (اتفصل من EnhancedTransferManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function TransferPendingTab({ ctx }) {
  const {
    AGE_CLS, MAX_CODE_ATTEMPTS, StatusBadge, activeTab, appUser, canActOnTransfer, canReceiveTransfer, canReject, cancelOrphan, cancelOwn, destName, getPriorityColor, getTransferItems, handleApprove, handleReissueCode, handleShip, handleShowCode, isMainWarehouse, isPartsReq, nextStep, now, orphans, pendingRequests, pendingStats, remind, setReceiveCodeInput, setReceivingReq, setRejectingReq, setStageFilter, stageFilter, totalQty, viewTransferLog, warehouseMap,
  } = ctx;
  return (
    activeTab === 'pending' && (
          <>
          {/* ⏱️ ملخص الطلبات المعلّقة: كام طلب، الأقدم بقاله قد إيه، ومين مستني مين */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl p-4">
              <p className="text-[11px] font-bold text-slate-500">طلبات معلّقة</p>
              <p className="text-2xl font-black text-slate-800 dark:text-white">{pendingStats.total}</p>
              <p className="text-[11px] text-slate-500 mt-1">موافقة {pendingStats.pending} · شحن {pendingStats.approved} · استلام {pendingStats.shipped}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl p-4">
              <p className="text-[11px] font-bold text-slate-500">مطلوب منك تتحرك</p>
              <p className="text-2xl font-black text-teal-700 dark:text-teal-300">{pendingStats.mine}</p>
              <p className="text-[11px] text-slate-500 mt-1">طلبات قطع غيار: {pendingStats.parts}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl p-4">
              <p className="text-[11px] font-bold text-slate-500">أقدم طلب مستني</p>
              <p className={`text-lg font-black mt-1 inline-block px-2 rounded-lg ${pendingStats.oldest ? AGE_CLS[pendingStats.oldest.level] : 'text-slate-400'}`}>{pendingStats.oldest ? pendingStats.oldest.text : '—'}</p>
            </div>
            <div className={`border rounded-2xl p-4 ${pendingStats.late ? 'bg-rose-50 border-rose-200 dark:bg-rose-900/20 dark:border-rose-800' : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700'}`}>
              <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1"><AlertTriangle size={12}/> متأخرة (أكتر من يوم)</p>
              <p className={`text-2xl font-black ${pendingStats.late ? 'text-rose-600' : 'text-slate-800 dark:text-white'}`}>{pendingStats.late}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {[
              { id: 'all', label: `الكل (${pendingStats.total})` },
              { id: 'mine', label: `مطلوب مني (${pendingStats.mine})` },
              { id: 'pending', label: `مستني موافقة (${pendingStats.pending})` },
              { id: 'approved', label: `مستني شحن (${pendingStats.approved})` },
              { id: 'shipped', label: `في الطريق (${pendingStats.shipped})` },
              { id: 'parts', label: `قطع غيار لتذاكر/فواتير (${pendingStats.parts})` },
              { id: 'late', label: `متأخرة (${pendingStats.late})` },
            ].map((f) => (
              <button key={f.id} onClick={() => setStageFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${stageFilter === f.id ? 'bg-teal-600 text-white border-teal-600' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400'}`}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-bold border-b text-[11px] uppercase">
                  <tr>
                    <th className="p-4">من مخزن</th>
                    <th className="p-4">إلى مخزن</th>
                    <th className="p-4">المنتج</th>
                    <th className="p-4 text-center">الكمية</th>
                    <th className="p-4">الأولوية</th>
                    <th className="p-4">المرحلة</th>
                    <th className="p-4">بقاله</th>
                    <th className="p-4">بواسطة</th>
                    <th className="p-4">ملاحظات</th>
                    <th className="p-4">سجل</th>
                    <th className="p-4 text-center">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-700">
                  {pendingRequests.length === 0 ? <tr><td colSpan={11} className="p-12 text-center text-slate-400">{stageFilter === 'all' ? 'مفيش طلبات جارية' : 'مفيش طلبات في الفلتر ده'}</td></tr> :
                    pendingRequests.map(req => (
                      <tr key={req.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                        <td className="p-4 font-black text-teal-700 dark:text-teal-400">{warehouseMap[req.fromWarehouseId]}</td>
                        <td className="p-4 font-black text-teal-700 dark:text-teal-400">{destName(req)}</td>
                        <td className="p-4">
                          {getTransferItems(req).map((it, idx) => (
                            <div key={idx} className="mb-1 last:mb-0">
                              <p className="font-bold text-slate-800 dark:text-white">{it.itemName} <span className="text-teal-600 dark:text-teal-400">× {it.requestedQty}</span></p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{it.serialNumber}</p>
                            </div>
                          ))}
                        </td>
                        <td className="p-4 text-center font-black text-lg text-slate-700 dark:text-slate-300">{totalQty(req)}</td>
                        <td className="p-4">
                          <span className={`px-2 py-1 rounded-full text-[11px] font-bold ${getPriorityColor(req.priority)}`}>
                            {req.priority === 'high' ? 'عالية' : req.priority === 'normal' ? 'عادية' : 'منخفضة'}
                          </span>
                        </td>
                        <td className="p-4">
                          <StatusBadge status={req.status} />
                          {req.status === 'shipped' && (req.codeAttempts || 0) >= MAX_CODE_ATTEMPTS && (
                            <p className="text-[11px] text-rose-600 mt-1">الاستلام موقوف - يحتاج كود جديد</p>
                          )}
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{nextStep(req)}</p>
                          {orphans.has(req.id) && (
                            <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1"><AlertTriangle size={11}/> {req.purpose === 'ticket' ? 'التذكرة اتمسحت' : 'الفاتورة اتلغت/اتقفلت'}</p>
                          )}
                        </td>
                        <td className="p-4 text-xs whitespace-nowrap">
                          {(() => { const a = waitingAge(req.createdAt, now); return (
                            <span className={`px-2 py-1 rounded-lg font-bold inline-flex items-center gap-1 ${AGE_CLS[a.level]}`}><Clock size={11}/> {a.text}</span>
                          ); })()}
                          <p className="text-[11px] text-slate-500 mt-1">اتطلب: {formatDate(req.createdAt)}</p>
                          {req.processedAt && <p className="text-[11px] text-slate-500">اتوافق: {formatDate(req.processedAt)}</p>}
                          {req.shippedAt && <p className="text-[11px] text-slate-500">اتشحن: {formatDate(req.shippedAt)}</p>}
                          {req.lastReminderAt && <p className="text-[11px] text-amber-600">آخر تذكير: {formatDate(req.lastReminderAt)}</p>}
                        </td>
                        <td className="p-4 text-xs text-slate-500 dark:text-slate-400">
                          <p className="font-bold text-slate-700 dark:text-slate-300 mb-0.5">{req.requestedBy}</p>
                          <p className="text-[11px]">{formatDate(req.createdAt)}</p>
                        </td>
                        <td className="p-4 text-xs text-slate-500 dark:text-slate-400 max-w-[150px] truncate">
                          {req.notes || '-'}
                        </td>
                        <td className="p-4">
                          <button 
                            onClick={() => viewTransferLog(req)}
                            className="text-teal-600 dark:text-teal-400 hover:underline text-xs"
                          >
                            عرض السجل
                          </button>
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex justify-center gap-2 flex-wrap">
                            {orphans.has(req.id) && (canActOnTransfer(req) || req.requestedById === appUser.id) && (
                              <button onClick={() => cancelOrphan(req)} className="bg-rose-600 text-white px-3 py-2 rounded-xl hover:bg-rose-700 text-xs font-bold flex items-center gap-1" title="إلغاء الطلب اليتيم">
                                <Ban size={14}/> إلغاء الطلب
                              </button>
                            )}
                            {isPartsReq(req) && req.status === 'pending' && req.requestedById === appUser.id && !orphans.has(req.id) && (
                              <>
                                <button onClick={() => remind(req)} className="bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-3 py-2 rounded-xl hover:bg-amber-500 hover:text-white text-xs font-bold flex items-center gap-1" title="تذكير مسؤول المخزن">
                                  <BellRing size={14}/> تذكير
                                </button>
                                <button onClick={() => cancelOwn(req)} className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-3 py-2 rounded-xl hover:bg-slate-200 text-xs font-bold flex items-center gap-1" title="إلغاء طلبي">
                                  <Ban size={14}/> إلغاء
                                </button>
                              </>
                            )}
                            {req.status === 'pending' && canActOnTransfer(req) && !orphans.has(req.id) && (
                              <button onClick={()=>handleApprove(req)} className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-3 py-2 rounded-xl hover:bg-emerald-500 dark:hover:bg-emerald-800 hover:text-white text-xs font-bold flex items-center gap-1" title="موافقة">
                                <Check size={16}/> موافقة
                              </button>
                            )}
                            {req.status === 'approved' && canActOnTransfer(req) && (
                              <button onClick={()=>handleShip(req)} className="bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 px-3 py-2 rounded-xl hover:bg-indigo-600 hover:text-white text-xs font-bold flex items-center gap-1" title="تم الإرسال">
                                <Truck size={16}/> تم الإرسال
                              </button>
                            )}
                            {req.status === 'shipped' && canActOnTransfer(req) && (
                              <>
                                <button onClick={()=>handleShowCode(req)} className="bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-3 py-2 rounded-xl hover:bg-amber-500 hover:text-white text-xs font-bold flex items-center gap-1" title="عرض كود الاستلام">
                                  <KeyRound size={16}/> الكود
                                </button>
                                <button onClick={()=>handleReissueCode(req)} className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-3 py-2 rounded-xl hover:bg-slate-200 text-xs font-bold" title="إعادة إصدار كود جديد">
                                  كود جديد
                                </button>
                              </>
                            )}
                            {req.status === 'shipped' && canReceiveTransfer(req) && (
                              <button onClick={()=>{ setReceivingReq(req); setReceiveCodeInput(''); }} className="bg-emerald-600 text-white px-3 py-2 rounded-xl hover:bg-emerald-700 text-xs font-bold flex items-center gap-1" title="تم الاستلام">
                                <PackageCheck size={16}/> تم الاستلام
                              </button>
                            )}
                            {(req.status === 'pending' || req.status === 'approved') && canActOnTransfer(req) && (isPartsReq(req) || canReject || isMainWarehouse) && (
                              <button onClick={()=>setRejectingReq(req)} className="bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 p-2 rounded-xl hover:bg-rose-500 dark:hover:bg-rose-800 hover:text-white" title="رفض / إلغاء">
                                <X size={16}/>
                              </button>
                            )}
                            {!(canActOnTransfer(req) || (req.status === 'shipped' && canReceiveTransfer(req))) && (
                              <span className="bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 px-3 py-1.5 rounded-lg text-[11px] font-bold border border-amber-100 dark:border-amber-800 flex items-center gap-1 w-max">
                                <Loader2 size={12} className="animate-spin"/> {req.status === 'shipped' ? 'في الطريق إليك' : 'بالانتظار'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  }
                </tbody>
              </table>
            </div>
          </div>
          </>
        )
  );
}
