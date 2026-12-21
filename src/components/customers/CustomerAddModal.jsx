import React from 'react';
import { UserCog, X, MapPin, Users, Save } from 'lucide-react';
import { EGYPT_GOVERNORATES } from '../../constants/misc';

// مودال إضافة/تعديل عميل
// (اتفصل من EnhancedCustomerManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function CustomerAddModal({ ctx }) {
  const {
    availableModels, callCenters, handleAddCustomer, newCust, setNewCust, setShowAddModal, showAddModal, systemSettings,
  } = ctx;
  return (
    showAddModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-[1.5rem] p-6 w-full max-w-4xl shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl text-slate-800 dark:text-white flex items-center gap-2">
                <UserCog className="text-teal-600"/> تسجيل بيانات عميل جديد
              </h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-rose-600">
                <X size={24}/>
              </button>
            </div>
            <form onSubmit={handleAddCustomer} className="space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">اسم العميل *</label>
                     <input 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold" 
                       value={newCust.name} 
                       onChange={e=>setNewCust({...newCust, name:e.target.value})} 
                       placeholder="الاسم بالكامل" 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">رقم الهاتف *</label>
                     <input 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold font-mono" 
                       value={newCust.phone} 
                       onChange={e=>setNewCust({...newCust, phone:e.target.value})} 
                       placeholder="01XXXXXXXXX" 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">البريد الإلكتروني</label>
                     <input 
                       type="email"
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold" 
                       value={newCust.email} 
                       onChange={e=>setNewCust({...newCust, email:e.target.value})} 
                       placeholder="example@domain.com" 
                     />
                  </div>
               </div>

               <div className="bg-sky-50 dark:bg-sky-900/30 p-4 rounded-xl border border-sky-100 dark:border-sky-800">
                  <h4 className="font-bold text-sm text-sky-900 dark:text-sky-300 mb-3 flex items-center gap-2">
                    <MapPin size={16}/> عنوان العميل
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                     <div>
                        <label className="block text-xs font-bold text-sky-800 dark:text-sky-400 mb-1">المحافظة</label>
                        <select 
                          className="w-full border border-sky-200 dark:border-sky-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold"
                          value={newCust.governorate}
                          onChange={e => setNewCust({...newCust, governorate: e.target.value})}
                        >
                           <option value="">-- اختر المحافظة --</option>
                           {EGYPT_GOVERNORATES.map(gov => (
                             <option key={gov} value={gov}>{gov}</option>
                           ))}
                        </select>
                     </div>
                     <div>
                        <label className="block text-xs font-bold text-sky-800 dark:text-sky-400 mb-1">المدينة / المركز</label>
                        <input 
                          className="w-full border border-sky-200 dark:border-sky-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold" 
                          value={newCust.city} 
                          onChange={e=>setNewCust({...newCust, city:e.target.value})} 
                          placeholder="مثال: مدينة نصر" 
                        />
                     </div>
                     <div>
                        <label className="block text-xs font-bold text-sky-800 dark:text-sky-400 mb-1">العنوان بالتفصيل</label>
                        <input 
                          className="w-full border border-sky-200 dark:border-sky-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold" 
                          value={newCust.address} 
                          onChange={e=>setNewCust({...newCust, address:e.target.value})} 
                          placeholder="الشارع - العمارة - الشقة" 
                        />
                     </div>
                  </div>
               </div>

               <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl border border-teal-100 dark:border-teal-800">
                  <div>
                     <label className="block text-xs font-bold text-teal-900 dark:text-teal-300 mb-1">المنتج (التصنيف)</label>
                     <select 
                       className="w-full border border-teal-100 dark:border-teal-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold" 
                       value={newCust.productCategory} 
                       onChange={e=>setNewCust({...newCust, productCategory: e.target.value, productModel: ''})}
                     >
                        <option value="">-- اختر المنتج --</option>
                        {(systemSettings.productCategories || []).map((cat, idx) => (
                           <option key={idx} value={cat.name}>{cat.name}</option>
                        ))}
                     </select>
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-teal-900 dark:text-teal-300 mb-1">الموديل</label>
                     <select 
                       disabled={!newCust.productCategory} 
                       className="w-full border border-teal-100 dark:border-teal-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:opacity-60" 
                       value={newCust.productModel} 
                       onChange={e=>setNewCust({...newCust, productModel: e.target.value})}
                     >
                        <option value="">-- اختر الموديل --</option>
                        {availableModels.map((mod, idx) => (
                           <option key={idx} value={mod}>{mod}</option>
                        ))}
                     </select>
                  </div>
               </div>

              <div className="bg-emerald-50 dark:bg-emerald-900/30 p-4 rounded-xl border border-emerald-100 dark:border-emerald-800">
  <h4 className="font-bold text-sm text-emerald-900 dark:text-emerald-300 mb-3 flex items-center gap-2">
    <Users size={16}/> تعيين المسؤولين
  </h4>
  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
     
    {/* الفني المختص - ✅ من الإعدادات (systemSettings.technicians) */}
    <div>
      <label className="block text-xs font-bold text-emerald-800 dark:text-emerald-400 mb-1">الفني المختص</label>
      <select 
        className="w-full border border-emerald-200 dark:border-emerald-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold"
        value={newCust.assignedTechnician}
        onChange={e => setNewCust({...newCust, assignedTechnician: e.target.value})}
      >
        <option value="">-- غير محدد --</option>
        {/* ✅ استخدام systemSettings.technicians من الإعدادات */}
        {(systemSettings.technicians || []).map((tech, idx) => (
          <option key={idx} value={tech}>{tech}</option>
        ))}
      </select>
    </div>
    
    {/* ✅ مركز الصيانة - معدل ليأخذ البيانات من systemSettings.maintenanceCenters */}
    <div>
      <label className="block text-xs font-bold text-emerald-800 dark:text-emerald-400 mb-1">مركز الصيانة</label>
      <select 
        className="w-full border border-emerald-200 dark:border-emerald-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold"
        value={newCust.assignedMaintenanceCenter}
        onChange={e => setNewCust({...newCust, assignedMaintenanceCenter: e.target.value})}
      >
        <option value="">-- غير محدد --</option>
        {(systemSettings.maintenanceCenters || []).map(center => (
          <option key={center.value || center} value={center.value || center}>
            {center.name || center}
          </option>
        ))}
      </select>
    </div>
    
    {/* الكول سنتر - يبقى كما هو من الموظفين */}
    <div>
      <label className="block text-xs font-bold text-emerald-800 dark:text-emerald-400 mb-1">الكول سنتر</label>
      <select 
        className="w-full border border-emerald-200 dark:border-emerald-800 p-3 rounded-xl focus:border-teal-500 outline-none bg-white dark:bg-slate-900 text-sm font-bold"
        value={newCust.assignedCallCenter}
        onChange={e => setNewCust({...newCust, assignedCallCenter: e.target.value})}
      >
        <option value="">-- غير محدد --</option>
        {callCenters.map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
    </div>
    
  </div>
</div>

               <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تاريخ الميلاد</label>
                     <input 
                       type="date"
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold" 
                       value={newCust.birthDate} 
                       onChange={e=>setNewCust({...newCust, birthDate: e.target.value})} 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">رقم الهوية</label>
                     <input 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold" 
                       value={newCust.idNumber} 
                       onChange={e=>setNewCust({...newCust, idNumber: e.target.value})} 
                       placeholder="رقم البطاقة" 
                     />
                  </div>
               </div>

               <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الوسوم</label>
                  <input 
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold" 
                    value={newCust.tags?.join(', ')} 
                    onChange={e=>setNewCust({...newCust, tags: e.target.value.split(',').map(t => t.trim())})} 
                    placeholder="وسم1, وسم2, وسم3" 
                  />
               </div>

               <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">العطل / المشكلة</label>
                  <textarea 
                    rows={2} 
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold resize-none" 
                    value={newCust.issue} 
                    onChange={e=>setNewCust({...newCust, issue:e.target.value})} 
                    placeholder="وصف المشكلة التي يواجهها العميل..." 
                  />
               </div>
               
               <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">ملاحظات إضافية</label>
                  <textarea 
                    rows={2}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl focus:border-teal-500 outline-none bg-slate-50 dark:bg-slate-900 text-sm font-bold resize-none" 
                    value={newCust.notes} 
                    onChange={e=>setNewCust({...newCust, notes:e.target.value})} 
                    placeholder="أي تفاصيل أخرى..." 
                  />
               </div>

               <div className="flex gap-3 pt-4 border-t">
                  <button 
                    type="submit" 
                    className="flex-1 bg-teal-600 text-white py-3.5 rounded-xl font-bold hover:bg-teal-700 shadow-md transition-colors flex items-center justify-center gap-2"
                  >
                    <Save size={18}/> حفظ البيانات
                  </button>
                  <button 
                    type="button" 
                    onClick={()=>setShowAddModal(false)} 
                    className="px-6 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3.5 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                  >
                    إلغاء
                  </button>
               </div>
            </form>
          </div>
        </div>
      )
  );
}
