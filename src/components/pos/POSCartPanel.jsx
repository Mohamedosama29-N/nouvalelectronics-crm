import React from 'react';
import { Search, ScanLine, X, Receipt, Link2 as LinkIcon } from 'lucide-react';
import { sanitizeQty } from '../../utils/invoiceNumber';
import { BarcodeScannerModal } from '../common/BarcodeScannerModal';
import { HELD_INVOICE_LABELS } from '../../utils/partsRequest';
import { PosSuggestions } from '../ai/PosSuggestions';

// البحث والسلة
// (اتفصل من POSManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function POSCartPanel({ ctx }) {
  const {
    appUser, cancelHeld, cart, handleClearCart, handleRemoveFromCart, handleSearch, heldList, resumeHeld, search, sellQty, setCart, setSearch, setSellQty, setShowScanner, showScanner,
  } = ctx;
  return (
    <div className="space-y-6">

          {/* ===== شريط البحث ===== */}
          <form onSubmit={handleSearch} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm flex flex-wrap sm:flex-nowrap gap-3">
            <div className="basis-full sm:basis-auto flex-1 min-w-0 flex items-center bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700 focus-within:border-teal-500 transition-colors">
              <Search className="mr-4 text-slate-400 shrink-0" size={20}/>
              <input 
                className="flex-1 min-w-0 border-none bg-transparent p-3.5 outline-none text-lg font-mono tracking-wide text-slate-700 dark:text-slate-300 placeholder-slate-300 dark:placeholder-slate-600" 
                placeholder="مرر الباركود أو اكتب رقم المنتج..." 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
                autoFocus 
              />
            </div>
            <input
              type="number"
              min="1"
              className="w-20 border border-slate-200 dark:border-slate-700 rounded-xl text-center font-bold bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-white outline-none focus:border-teal-500"
              value={sellQty}
              onChange={e => setSellQty(sanitizeQty(e.target.value))}
            />
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 rounded-xl font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors flex items-center gap-2"
              title="مسح باركود بالكاميرا"
            >
              <ScanLine size={18}/> مسح
            </button>
            <button 
              type="submit" 
              className="flex-1 sm:flex-none justify-center py-3 sm:py-0 bg-teal-600 text-white px-6 rounded-xl font-bold text-sm shadow-sm hover:bg-teal-700 transition-colors flex items-center gap-2"
            >
              <Search size={18}/> إضافة
            </button>
          </form>
          {showScanner && (
            <BarcodeScannerModal
              onDetected={(code) => { setShowScanner(false); setSearch(code); handleSearch(null, code); }}
              onClose={() => setShowScanner(false)}
            />
          )}

          {/* ===== السلة ===== */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
            <div className="bg-slate-50 dark:bg-slate-900/50 px-5 py-3.5 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
              <h3 className="font-black text-slate-800 dark:text-white flex items-center gap-2">
                السلة
                {cart.length > 0 && (
                  <span key={cart.length} className="anim-pop bg-teal-600 text-white text-[11px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
                    {cart.length}
                  </span>
                )}
              </h3>
              {cart.length > 0 && (
                <button
                  onClick={handleClearCart}
                  className="text-rose-500 hover:text-rose-700 text-xs font-bold flex items-center gap-1"
                >
                  <X size={14}/> تفريغ السلة
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-slate-300 dark:text-slate-600">
                <Receipt size={40} className="mb-3 opacity-50 anim-float"/>
                <p className="text-sm font-bold text-slate-400 dark:text-slate-500">السلة فاضية</p>
                <p className="text-xs mt-1">ابحث عن صنف بالباركود أو الاسم فوق عشان تضيفه</p>
              </div>
            ) : (
              <div className="max-h-[50vh] overflow-y-auto custom-scrollbar divide-y divide-slate-50 dark:divide-slate-700/50">
                {cart.map((item, idx) => (
                  <div key={idx} className="anim-slide-in flex items-center justify-between gap-3 p-4 hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.isService ? 'bg-violet-50 dark:bg-violet-900/30 text-violet-500' : 'bg-teal-50 dark:bg-teal-900/30 text-teal-500'}`}>
                        {(item.isService || item.fromTicket) ? <LinkIcon size={16}/> : <Receipt size={16}/>}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 dark:text-white text-sm truncate">{item.name}</p>
                        <p className="text-xs text-slate-400 dark:text-slate-500 font-mono">{item.serialNumber} {item.quantity > 1 ? `× ${item.quantity}` : ''}</p>
                      </div>
                    </div>

                    {!item.isService && (
                      <label className="flex items-center gap-1.5 cursor-pointer shrink-0" title="تحت الضمان">
                        <input
                          type="checkbox"
                          checked={item.underWarranty || false}
                          onChange={(e) => {
                            const updatedCart = [...cart];
                            updatedCart[idx] = { ...updatedCart[idx], underWarranty: e.target.checked };
                            setCart(updatedCart);
                          }}
                          className="w-4 h-4 accent-emerald-600"
                        />
                        <span className={`text-[11px] font-bold whitespace-nowrap ${item.underWarranty ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                          ضمان
                        </span>
                      </label>
                    )}

                    {!item.isService && !item.underWarranty && (
                      <input
                        type="number"
                        min="0"
                        placeholder="أشهر"
                        value={item.warrantyMonths || ''}
                        onChange={(e) => {
                          const updatedCart = [...cart];
                          updatedCart[idx] = { ...updatedCart[idx], warrantyMonths: Number(e.target.value) || 0 };
                          setCart(updatedCart);
                        }}
                        title="مدة ضمان هذا المنتج بالشهور"
                        className="w-14 border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 text-xs text-center bg-slate-50 dark:bg-slate-900 shrink-0"
                      />
                    )}

                    <span className={`font-black shrink-0 w-24 text-left ${item.underWarranty ? 'text-emerald-500 dark:text-emerald-400' : 'text-slate-800 dark:text-white'}`}>
                      {item.underWarranty ? '0 ج' : `${(item.price * item.quantity).toLocaleString('en-US')} ج`}
                    </span>

                    <button
                      onClick={() => handleRemoveFromCart(item)}
                      className="text-slate-300 dark:text-slate-600 hover:text-rose-500 shrink-0"
                    >
                      <X size={18}/>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 📦 الفواتير المعلّقة على قطع الغيار */}
          {heldList.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-amber-200 dark:border-amber-800 p-4 space-y-2">
              <h4 className="font-black text-sm">فواتير معلّقة على قطع الغيار ({heldList.length})</h4>
              {heldList.map((h) => {
                const lab = HELD_INVOICE_LABELS[h.status] || { text: h.status, icon: '' };
                return (
                  <div key={h.id} className="flex flex-wrap items-center gap-2 text-xs border-t border-slate-100 dark:border-slate-700 pt-2">
                    <span className="font-bold">{h.customerName || '—'}</span>
                    <span className="text-slate-500">{(h.cart || []).map((l) => l.name).join('، ').slice(0, 60)}</span>
                    <span className={`px-2 py-0.5 rounded-full font-bold ${h.status === 'ready' ? 'bg-emerald-100 text-emerald-700' : h.status === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{lab.icon} {lab.text}</span>
                    {h.status === 'rejected' && h.rejectReason && <span className="text-rose-600">({h.rejectReason})</span>}
                    {h.status === 'ready' && (
                      <button type="button" onClick={() => resumeHeld(h)} className="mr-auto px-3 py-1 rounded-lg bg-teal-600 text-white font-bold">كمّل الفاتورة</button>
                    )}
                    {h.status !== 'ready' && (
                      <button type="button" onClick={() => cancelHeld(h)} className="mr-auto px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 font-bold">إلغاء</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 🛒 اقتراحات "بيتشتروا مع بعض" (من تاريخ مبيعات المخزن) */}
          <PosSuggestions cart={cart} warehouseId={appUser?.assignedWarehouseId || 'main'} onAdd={(serial) => handleSearch(null, serial)} />
        </div>
  );
}
