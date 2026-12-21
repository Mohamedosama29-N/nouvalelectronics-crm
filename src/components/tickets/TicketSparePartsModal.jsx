import React from 'react';
import { X, Loader2, Search } from 'lucide-react';
import { showError } from '../../utils/alerts';
import { TicketRequestedParts } from './TicketRequestedParts';

// مودال إضافة قطع غيار لتذكرة موجودة
// (اتفصل من EnhancedTicketManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/**
 * 🧩 القطع والحساب (جوه التذكرة نفسها في تبويب «القطع والحساب»، ومن الجدول كمودال):
 * القطع المركّبة + المطلوبة من المخزن + إضافة قطعة + تسجيل دفعة
 * @param {{ ctx: Record<string, any>, ticket: any }} props
 */
export function TicketPartsPanel({ ctx, ticket }) {
  const {
    handleAddPayment, handleAddSparePart, handleRemoveSparePart, handleSearchSparePart, searchingSpareParts, setSparePartResults, setSparePartSearch, sparePartResults, sparePartSearch, warehouseMap,
  } = ctx;
  return (
      <div className="space-y-6">
              <div className="border rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/50">
                    <tr>
                      <th className="p-3">القطعة</th>
                      <th className="p-3 text-center">الكمية</th>
                      <th className="p-3 text-center">السعر</th>
                      <th className="p-3 text-center">الإجمالي</th>
                      <th className="p-3"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(ticket.spareParts || []).map((p, i) => (
                      <tr key={i}>
                        <td className="p-3 font-bold">{p.name}</td>
                        <td className="p-3 text-center">{p.quantity}</td>
                        <td className="p-3 text-center">{p.price} ج</td>
                        <td className="p-3 text-center font-black">{p.quantity * p.price} ج</td>
                        <td className="p-3 text-center">
                          <button aria-label="إغلاق" onClick={() => handleRemoveSparePart(ticket.id, p.id)} className="text-rose-500 hover:text-rose-700">
                            <X size={16}/>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {(ticket.spareParts || []).length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-400">مفيش قطع غيار</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              
              {/* 📦 قطع مطلوبة من المخزن ولسه ما اتضافتش (بتظهر هنا من أول ما تتطلب) */}
              <div>
                <h4 className="font-bold mb-2 text-sm">قطع مطلوبة من المخزن</h4>
                <TicketRequestedParts ticket={ticket} warehouseMap={warehouseMap} />
              </div>

              <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                <h4 className="font-bold mb-3">إضافة قطعة غيار من المخزون</h4>
                <div className="flex gap-2">
                  <input
                    className="flex-1 border p-2.5 rounded-lg text-sm bg-white dark:bg-slate-900"
                    placeholder="ابحث بالاسم أو السيريال..."
                    value={sparePartSearch}
                    onChange={e => setSparePartSearch(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSearchSparePart(); } }}
                  />
                  <button type="button" onClick={() => handleSearchSparePart()} className="bg-teal-600 text-white px-4 rounded-lg font-bold text-sm flex items-center gap-1">
                    {searchingSpareParts ? <Loader2 size={14} className="animate-spin"/> : <Search size={14}/>} بحث
                  </button>
                </div>

                {sparePartResults.length > 0 && (
                  <div className="mt-3 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-700 max-h-48 overflow-y-auto">
                    {sparePartResults.map(item => (
                      <button
                        key={item.id}
                        onClick={() => {
                          handleAddSparePart(ticket.id, {
                            id: item.id,
                            serialNumber: item.serialNumber,
                            name: item.name,
                            quantity: 1,
                            price: Number(item.price) || 0,
                          });
                          setSparePartResults([]);
                          setSparePartSearch('');
                        }}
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
                {sparePartResults.length === 0 && sparePartSearch && !searchingSpareParts && (
                  <p className="text-xs text-slate-400 mt-2">جرب البحث بجزء من الاسم أو السيريال</p>
                )}

                {/* 🆕 بديل يدوي لو القطعة مش موجودة أصلاً في المخزون (اتجابت خصيصًا مثلاً) */}
                <details className="mt-3">
                  <summary className="text-xs font-bold text-slate-400 cursor-pointer hover:text-slate-600 dark:hover:text-slate-300">
                    القطعة مش موجودة في المخزون؟ أضفها يدويًا
                  </summary>
                  <div className="grid grid-cols-4 gap-3 mt-2">
                    <input className="col-span-2 border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" placeholder="اسم القطعة" id="partName" />
                    <input type="number" className="border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" placeholder="الكمية" id="partQty" defaultValue="1" />
                    <input type="number" className="border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" placeholder="السعر" id="partPrice" />
                  </div>
                  <button onClick={() => {
                    const name = /** @type {HTMLInputElement} */ (document.getElementById('partName')).value;
                    const qty = parseInt(/** @type {HTMLInputElement} */ (document.getElementById('partQty')).value) || 1;
                    const price = parseFloat(/** @type {HTMLInputElement} */ (document.getElementById('partPrice')).value) || 0;
                    if (!name) return showError("من فضلك اكتب اسم القطعة");
                    handleAddSparePart(ticket.id, { name, quantity: qty, price });
                    /** @type {HTMLInputElement} */ (document.getElementById('partName')).value = '';
                    /** @type {HTMLInputElement} */ (document.getElementById('partPrice')).value = '';
                  }} className="mt-2 w-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-white py-2 rounded-lg font-bold text-sm">إضافة يدوية (بدون ربط بالمخزون)</button>
                </details>
              </div>
              
              <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl">
                <h4 className="font-bold mb-3">إضافة دفعة</h4>
                <div className="flex gap-3">
                  <input type="number" className="flex-1 border p-2 rounded-lg text-sm bg-white dark:bg-slate-900" placeholder="المبلغ" id="paymentAmount" />
                  <button onClick={() => {
                    const amount = parseFloat(/** @type {HTMLInputElement} */ (document.getElementById('paymentAmount')).value);
                    if (!amount || amount <= 0) return showError("مبلغ غير صحيح");
                    handleAddPayment(ticket.id, amount);
                    /** @type {HTMLInputElement} */ (document.getElementById('paymentAmount')).value = '';
                  }} className="bg-emerald-600 text-white px-6 py-2 rounded-lg font-bold text-sm">إضافة</button>
                </div>
              </div>
      </div>
  );
}

/** @param {Record<string, any>} props */
export function TicketSparePartsModal({ ctx }) {
  const { selectedTicket, setShowSparePartsModal, showSparePartsModal } = ctx;
  return (
    showSparePartsModal && selectedTicket && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl">قطع غيار التذكرة #{selectedTicket.ticketNumber}</h3>
              <button aria-label="إغلاق" onClick={() => setShowSparePartsModal(false)} className="hover:text-rose-600"><X size={24}/></button>
            </div>
            <TicketPartsPanel ctx={ctx} ticket={selectedTicket} />
            <button onClick={() => setShowSparePartsModal(false)} className="mt-6 w-full bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-bold">إغلاق</button>
          </div>
        </div>
      )
  );
}
