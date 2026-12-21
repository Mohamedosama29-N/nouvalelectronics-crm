import React from 'react';
import { ScanLine, Search, X, Plus, ArrowRightLeft } from 'lucide-react';
import { BarcodeScannerModal } from '../common/BarcodeScannerModal';

// تبويب طلب تحويل جديد
// (اتفصل من EnhancedTransferManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function TransferNewRequestTab({ ctx }) {
  const {
    activeTab, canSeeSourceQty, cart, currentWarehouseId, handleAddToCart, handleSearchProduct, handleSubmitRequest, inventory, isMainWarehouse, mainName, priority, removeFromCart, reqQty, searchProduct, searchResults, selectProduct, selectedProduct, setPriority, setReqQty, setSearchProduct, setSelectedProduct, setShowScanner, setToWarehouseId, setTransferNotes, showScanner, toWarehouseId, transferNotes, updateCartQty, warehouseMap,
  } = ctx;
  return (
    activeTab === 'new' && (
          <div className="max-w-xl mx-auto space-y-6">
            <div className="bg-teal-50 dark:bg-teal-900/30 p-5 rounded-2xl border border-teal-100 dark:border-teal-800 text-teal-800 dark:text-teal-300 font-bold text-sm leading-relaxed shadow-sm">
              {isMainWarehouse
                ? 'ابحث عن المنتج في مخزنك واختر الكمية والفرع المرسل إليه.'
                : 'ابحث عن أي منتج موجود في المخزن الرئيسي حتى لو مش موجود عندك. بعد موافقة المخزن الرئيسي وإرسال الطلب، هتستلمه بكود الاستلام وهيتضاف لمخزنك - كصنف جديد أو زيادة في الكمية الموجودة.'}
            </div>

            <form onSubmit={handleSearchProduct} className="flex gap-3">
              <input 
                className="flex-1 border border-slate-200 dark:border-slate-700 p-3 rounded-xl outline-none font-bold text-right bg-white dark:bg-slate-900 focus:border-teal-500" 
                placeholder={isMainWarehouse ? "ابحث بالاسم أو السيريال..." : `ابحث بالاسم أو السيريال في ${mainName}...`} 
                value={searchProduct} 
                onChange={e=>setSearchProduct(e.target.value)} 
              />
              <button type="button" onClick={() => setShowScanner(true)} className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-3 rounded-xl font-bold hover:bg-slate-200" title="مسح باركود بالكاميرا">
                <ScanLine size={18}/>
              </button>
              <button type="submit" className="bg-teal-600 text-white px-6 py-3 rounded-xl font-bold shadow-sm hover:bg-teal-700">
                <Search size={18}/>
              </button>
            </form>
            {showScanner && (
              <BarcodeScannerModal
                onDetected={(code) => { setShowScanner(false); setSearchProduct(code); handleSearchProduct(null, code); }}
                onClose={() => setShowScanner(false)}
              />
            )}

            {searchResults.length > 1 && (
              <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-sm">
                <p className="px-5 pt-4 pb-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                  لقينا {searchResults.length} أصناف مطابقة - اختر الصنف الصحيح:
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-700">
                  {searchResults.map(item => (
                    <button
                      key={item.id}
                      onClick={() => selectProduct(item)}
                      className="w-full text-right px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-bold text-slate-800 dark:text-white">{item.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">{item.serialNumber}</p>
                      </div>
                      <span className={`text-xs font-bold px-3 py-1 rounded-lg ${item.quantity > 0 ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300'}`}>
                        {canSeeSourceQty ? `الكمية: ${item.quantity}` : (item.quantity > 0 ? 'متوفر' : 'غير متوفر')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedProduct && (
              <div className="bg-white dark:bg-slate-800 border-2 border-teal-100 dark:border-teal-800 rounded-2xl p-6 shadow-md space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="font-black text-lg text-slate-800 dark:text-white">{selectedProduct.name}</h3>
                  <button onClick={() => setSelectedProduct(null)} className="text-slate-400 dark:text-slate-500 hover:text-rose-500">
                    <X size={18}/>
                  </button>
                </div>
                <p className="text-slate-500 dark:text-slate-400 font-mono text-sm">{selectedProduct.serialNumber}</p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 px-4 py-2 rounded-xl font-bold text-sm">
                    {canSeeSourceQty ? `${isMainWarehouse ? 'المتاح في مخزنك' : 'المتاح في المخزن الرئيسي'}: ${selectedProduct.quantity}` : 'متوفر في المخزن الرئيسي'}
                  </div>
                  <div className="bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 px-4 py-2 rounded-xl font-bold text-sm">
                    السعر: {selectedProduct.price} ج
                  </div>
                </div>
                {!isMainWarehouse && (() => {
                  const ownQty = inventory.find(i => i.serialNumber === selectedProduct.serialNumber)?.quantity;
                  return (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {ownQty
                        ? `عندك حاليًا ${ownQty} قطعة من الصنف ده - الكمية المطلوبة هتُضاف عليها بعد الموافقة.`
                        : 'الصنف ده مش موجود عندك حاليًا - هيتضاف كصنف جديد في مخزنك بعد الموافقة.'}
                    </p>
                  );
                })()}

                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                    الكمية المطلوبة
                    {cart.find(c => c.serialNumber === selectedProduct.serialNumber) && (
                      <span className="text-indigo-600 dark:text-indigo-400"> (مضاف للطلب: {cart.find(c => c.serialNumber === selectedProduct.serialNumber).requestedQty} - هتتجمّع عليها)</span>
                    )}
                  </label>
                  <input 
                    type="number" 
                    min="1" 
                    max={canSeeSourceQty ? selectedProduct.quantity : undefined}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-center bg-white dark:bg-slate-900" 
                    value={reqQty} 
                    onChange={e=>setReqQty(Number(e.target.value))} 
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddToCart}
                  className="w-full bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-teal-700 transition-colors flex items-center justify-center gap-2"
                >
                  <Plus size={18}/> إضافة للطلب
                </button>
              </div>
            )}

            {(cart.length > 0 || selectedProduct) && (
              <div className="bg-white dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 rounded-2xl p-6 shadow-md space-y-4">
                <h3 className="font-black text-base text-slate-800 dark:text-white flex items-center gap-2">
                  <ArrowRightLeft size={18} className="text-teal-600"/> الطلب ({cart.length} {cart.length === 1 ? 'صنف' : 'أصناف'})
                </h3>

                {cart.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">اضغط "إضافة للطلب" بعد اختيار الكمية، وكرر البحث لإضافة أصناف تانية في نفس الطلب.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-700 border border-slate-100 dark:border-slate-700 rounded-xl overflow-hidden">
                    {cart.map(item => (
                      <div key={item.serialNumber} className="flex items-center gap-3 p-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-sm text-slate-800 dark:text-white truncate">{item.itemName}</p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{item.serialNumber}</p>
                        </div>
                        <input
                          type="number"
                          min="1"
                          className="w-20 border border-slate-200 dark:border-slate-700 p-2 rounded-lg font-bold text-center bg-white dark:bg-slate-900"
                          value={item.requestedQty}
                          onChange={e => updateCartQty(item.serialNumber, e.target.value)}
                        />
                        <button type="button" onClick={() => removeFromCart(item.serialNumber)} className="text-slate-400 hover:text-rose-500 p-1" title="حذف من الطلب">
                          <X size={16}/>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {isMainWarehouse && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">المخزن المرسل إليه</label>
                    <select 
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-white dark:bg-slate-900"
                      value={toWarehouseId}
                      onChange={e => setToWarehouseId(e.target.value)}
                    >
                      <option value="">-- اختر --</option>
                      {Object.entries(warehouseMap)
                        .filter(([id]) => id !== currentWarehouseId)
                        .map(([id, name]) => (
                          <option key={id} value={id}>{name}</option>
                        ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الأولوية</label>
                  <select
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-white dark:bg-slate-900"
                    value={priority}
                    onChange={e => setPriority(e.target.value)}
                  >
                    <option value="low">منخفضة</option>
                    <option value="normal">عادية</option>
                    <option value="high">عالية</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">ملاحظات</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold text-sm resize-none bg-white dark:bg-slate-900"
                    value={transferNotes}
                    onChange={e => setTransferNotes(e.target.value)}
                    placeholder="أي ملاحظات إضافية..."
                  />
                </div>

                <button 
                  onClick={handleSubmitRequest} 
                  className="w-full bg-slate-900 dark:bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-black dark:hover:bg-teal-700 transition-colors flex items-center justify-center gap-2"
                >
                  <ArrowRightLeft size={18}/> إرسال طلب التحويل
                </button>
              </div>
            )}
          </div>
        )
  );
}
