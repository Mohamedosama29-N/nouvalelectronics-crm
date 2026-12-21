import React from 'react';

// نافذة الدفع
// (اتفصل من POSManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function POSPaymentModal({ ctx }) {
  const {
    amountPaidNow, calculations, cashReceived, change, handleCheckout, invoice, isPartialPayment, paymentModal, setCashReceived, setInvoice, setPaymentModal, setSplit, split, splitTotal,
  } = ctx;
  return (
    paymentModal && (
        <div className="anim-fade fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="إتمام الدفع" className="anim-pop bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <h3 className="font-black text-lg mb-4 text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-700 pb-3">إتمام الدفع</h3>
            
            <div className="space-y-4">
              <div className="bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl">
                <p className="text-sm text-slate-600 dark:text-slate-400">المطلوب</p>
                <p className="text-3xl font-black text-teal-600 dark:text-teal-400">{calculations.finalTotal} ج</p>
              </div>

              {invoice.paymentMethod === 'cash' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">المبلغ المدفوع</label>
                    <input
                      type="number"
                      min="0"
                      aria-label="المبلغ المدفوع"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-center text-lg bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      value={cashReceived}
                      onChange={e => setCashReceived(Number(e.target.value))}
                      onKeyDown={e => { if (e.key === 'Enter' && cashReceived >= calculations.finalTotal) handleCheckout(); }}
                      autoFocus
                    />
                    {/* اختصارات سريعة: المبلغ بالظبط وأقرب مئة/خمسين فوقه */}
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      <button type="button" onClick={() => setCashReceived(calculations.finalTotal)}
                        className="py-2 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                        بالظبط
                      </button>
                      {[50, 100].map(step => {
                        const up = Math.ceil(calculations.finalTotal / step) * step;
                        return (
                          <button key={step} type="button" onClick={() => setCashReceived(up)}
                            className="py-2 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                            {up} ج
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {cashReceived > 0 && (
                    <div className="bg-emerald-50 dark:bg-emerald-900/30 p-4 rounded-xl">
                      <p className="text-sm text-slate-600 dark:text-slate-400">الباقي</p>
                      <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{Math.max(0, change)} ج</p>
                    </div>
                  )}
                </>
              )}

              {invoice.paymentMethod === 'card' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">آخر 4 أرقام من البطاقة</label>
                  <input
                    type="text"
                    maxLength={4}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-center bg-white dark:bg-slate-900"
                    value={invoice.cardLastFour}
                    onChange={e => setInvoice({...invoice, cardLastFour: e.target.value})}
                  />
                </div>
              )}

              {invoice.paymentMethod === 'split' && (
                <div className="space-y-2">
                  {[['cash', 'كاش'], ['card', 'فيزا / بطاقة'], ['instapay', 'إنستاباي'], ['wallet', 'محفظة']].map(([k, label]) => (
                    <div key={k} className="flex items-center gap-2">
                      <label className="w-28 text-xs font-bold text-slate-500 dark:text-slate-400">{label}</label>
                      <input type="number" min="0" inputMode="decimal" className="flex-1 border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl font-bold text-center bg-white dark:bg-slate-900" value={split[k]} onChange={e => setSplit({ ...split, [k]: e.target.value })} />
                    </div>
                  ))}
                  {(() => { const due = isPartialPayment ? Number(amountPaidNow) || 0 : calculations.finalTotal; const diff = Math.round((due - splitTotal) * 100) / 100; return (
                    <p className={`text-xs font-bold text-center ${Math.abs(diff) < 0.01 ? 'text-emerald-600' : 'text-rose-600'}`}>المجموع {splitTotal} من {due} {Math.abs(diff) < 0.01 ? '' : diff > 0 ? `(ناقص ${diff})` : `(زيادة ${-diff})`}</p>
                  ); })()}
                </div>
              )}

              {invoice.paymentMethod === 'transfer' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تفاصيل التحويل</label>
                  <textarea
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-white dark:bg-slate-900"
                    rows={3}
                    value={invoice.bankTransferDetails}
                    onChange={e => setInvoice({...invoice, bankTransferDetails: e.target.value})}
                    placeholder="رقم العملية، اسم البنك، التاريخ..."
                  />
                </div>
              )}

              <div className="flex gap-2 pt-4">
                <button
                  onClick={handleCheckout}
                  disabled={invoice.paymentMethod === 'cash' && cashReceived < calculations.finalTotal}
                  className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 active:scale-[0.98] transition-transform disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  تأكيد الدفع
                </button>
                <button
                  onClick={() => setPaymentModal(false)}
                  className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </div>
      )
  );
}
