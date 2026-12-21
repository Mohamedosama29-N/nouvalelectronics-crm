import React from 'react';
import { Search, ScanLine, RefreshCcw, Loader2, Package, ChevronRight, ChevronLeft } from 'lucide-react';
import { VirtualTable } from '../common/VirtualTable';

// جدول الأصناف
// (اتفصل من InventoryManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function InventoryTable({ ctx }) {
  const {
    PAGE_SIZE, availableTags, categories, currentPage, hasMore, items, loadItems, loadingData, search, searchFilters, selectedItems, selectedTags, setSearch, setSearchFilters, setSelectedTags, setShowScanner, tableColumns, toggleSelectAll, totalCount, warehouses,
  } = ctx;
  return (
    <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-4 border-b bg-slate-50 dark:bg-slate-900/50">
            <div className="flex flex-wrap gap-3">
              <div className="relative flex-1">
                <Search size={16} className="absolute right-3 top-3 text-slate-400" />
                <input 
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 pr-9 p-2.5 rounded-lg outline-none font-bold text-sm focus:border-teal-500 transition-colors" 
                  placeholder="بحث بالسيريال أو الاسم أو التصنيف..." 
                  value={search} 
                  onChange={e=>setSearch(e.target.value)} 
                  id="inventory-search"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowScanner(true)}
                className="px-3 py-2.5 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 rounded-lg text-sm font-bold hover:bg-teal-100 flex items-center gap-1"
                title="مسح باركود بالكاميرا"
              >
                <ScanLine size={16} /> مسح
              </button>
              
              <select 
                className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
                value={searchFilters.warehouse || ''}
                onChange={e => setSearchFilters({...searchFilters, warehouse: e.target.value})}
              >
                <option value="">كل المخازن</option>
                {warehouses.map(w => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              
              <select 
                className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
                value={searchFilters.category || ''}
                onChange={e => setSearchFilters({...searchFilters, category: e.target.value})}
              >
                <option value="">كل التصنيفات</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              
              <select 
                className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-lg text-sm font-bold bg-white dark:bg-slate-900"
                value={selectedTags.join(',')}
                onChange={e => setSelectedTags(e.target.value ? e.target.value.split(',') : [])}
              >
                <option value="">كل الوسوم</option>
                {availableTags.map(tag => (
                  <option key={tag} value={tag}>{tag}</option>
                ))}
              </select>
              
              <button
                onClick={() => {
                  setSearchFilters({});
                  setSelectedTags([]);
                  setSearch('');
                }}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-sm font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
              >
                <RefreshCcw size={16} />
              </button>
              
              {loadingData && <Loader2 className="animate-spin text-teal-500 mt-2" size={16}/>}
            </div>
          </div>

          {/* الجدول مع Virtual Scrolling */}
          <div className="overflow-hidden" style={{ height: '600px' }}>
            {items.length === 0 && !loadingData ? (
              <div className="flex flex-col items-center justify-center h-full text-slate-400">
                <Package size={48} className="mb-3 opacity-20"/>
                <p className="font-bold">مفيش نتائج</p>
              </div>
            ) : (
              <>
                <div className="flex bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 font-bold text-xs sticky top-0 z-10">
                  {tableColumns.map((col, idx) => (
                    <div key={idx} className="p-3" style={{ width: col.width }}>
                      {idx === 0 && (
                        <input 
                          type="checkbox" 
                          className="w-4 h-4 accent-teal-600"
                          checked={selectedItems.size === items.length && items.length > 0}
                          onChange={toggleSelectAll}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <VirtualTable 
                  data={items}
                  columns={tableColumns}
                  height={550}
                  rowHeight={50}
                />
              </>
            )}
          </div>

          {/* 📄 FIX: صفحات حقيقية بدل "تحميل المزيد" التراكمي */}
          {items.length > 0 && (
            <div className="p-3 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700 flex-wrap gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
                عرض {((currentPage - 1) * PAGE_SIZE) + 1} - {((currentPage - 1) * PAGE_SIZE) + items.length} من {totalCount.toLocaleString('ar-EG-u-nu-latn')} صنف
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => loadItems(currentPage - 1)}
                  disabled={currentPage <= 1 || loadingData}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                  title="الصفحة السابقة"
                >
                  <ChevronRight size={16} />
                </button>
                <span className="px-3 py-1.5 text-xs font-black text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg min-w-[90px] text-center">
                  {loadingData ? <Loader2 size={12} className="animate-spin inline"/> : `صفحة ${currentPage} من ${Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}`}
                </span>
                <button
                  onClick={() => loadItems(currentPage + 1)}
                  disabled={!hasMore || loadingData}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                  title="الصفحة التالية"
                >
                  <ChevronLeft size={16} />
                </button>
              </div>
            </div>
          )}
       </div>
  );
}
