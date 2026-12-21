import React from 'react';
import { UserPlus, X, Plus } from 'lucide-react';
import { USER_ROLES } from '../../constants/roles';
import { NO_BRANCH, NO_BRANCH_LABEL } from '../../utils/branch';

// مودال إضافة موظف
// (اتفصل من EnhancedUserManagement.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function UserAddModal({ ctx }) {
  const {
    departments, handleAddUser, maintenanceCenterNames, newUser, setNewUser, setShowAddModal, showAddModal, warehouses,
  } = ctx;
  return (
    showAddModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 w-full max-w-3xl shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl text-slate-800 dark:text-white flex items-center gap-2">
                <UserPlus className="text-teal-600"/> إضافة مستخدم جديد
              </h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-rose-600">
                <X size={24}/>
              </button>
            </div>
            <form onSubmit={handleAddUser} className="space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">اسم الموظف *</label>
                     <input 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={newUser.name} 
                       onChange={e=>setNewUser({...newUser, name:e.target.value})} 
                       placeholder="الاسم بالكامل" 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">رقم الهاتف</label>
                     <input 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold font-mono bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={newUser.phone} 
                       onChange={e=>setNewUser({...newUser, phone:e.target.value})} 
                       placeholder="01XXXXXXXXX" 
                       dir="ltr" 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">البريد الإلكتروني *</label>
                     <input 
                       type="email" 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold font-mono bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={newUser.email} 
                       onChange={e=>setNewUser({...newUser, email:e.target.value})} 
                       placeholder="employee@domain.com" 
                       dir="ltr" 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">كلمة المرور *</label>
                     <input 
                       type="text" 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold font-mono bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={newUser.pass} 
                       onChange={e=>setNewUser({...newUser, pass:e.target.value})} 
                       placeholder="كلمة المرور للدخول" 
                       dir="ltr" 
                     />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الرتبة</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.role} 
                      onChange={e=>setNewUser({...newUser, role:e.target.value})}>
                       {USER_ROLES.map(role => (
                         <option key={role.key} value={role.key}>{role.label}</option>
                       ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">القسم</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.department} 
                      onChange={e=>setNewUser({...newUser, department:e.target.value})}>
                       <option value="">-- اختر القسم --</option>
                       {departments.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الفرع المخصص</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.assignedWarehouseId} 
                      onChange={e=>setNewUser({...newUser, assignedWarehouseId:e.target.value})}>
                       {warehouses.filter(w => w.id !== NO_BRANCH).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                       <option value={NO_BRANCH}>{NO_BRANCH_LABEL} — مش تابع لأي فرع</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">مركز الصيانة (لبوابة المركز)</label>
                    <select className="w-full border p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
                      value={newUser.maintenanceCenter || ''} onChange={e=>setNewUser({...newUser, maintenanceCenter:e.target.value})}>
                      <option value="">— مش تابع لمركز —</option>
                      {maintenanceCenterNames.map(n=><option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">المسمى الوظيفي</label>
                    <input 
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.jobTitle} 
                      onChange={e=>setNewUser({...newUser, jobTitle:e.target.value})} 
                    />
                  </div>
               </div>

               <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تاريخ التعيين</label>
                    <input 
                      type="date"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.hireDate} 
                      onChange={e=>setNewUser({...newUser, hireDate:e.target.value})} 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الراتب</label>
                    <input 
                      type="number"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={newUser.salary} 
                      onChange={e=>setNewUser({...newUser, salary: Number(e.target.value)})} 
                    />
                  </div>
               </div>

               <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">ملاحظات</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
                    value={newUser.notes}
                    onChange={e=>setNewUser({...newUser, notes:e.target.value})}
                  />
               </div>
               
               <div className="bg-teal-50 dark:bg-teal-900/30 p-4 rounded-xl border border-teal-100 dark:border-teal-800">
                 <p className="text-xs text-teal-800 dark:text-teal-300 font-bold">
                   سيتم منح المستخدم الصلاحيات الافتراضية حسب الدور المختار، ويمكنك تعديلها لاحقاً من صفحة تعديل المستخدم.
                 </p>
               </div>

               <div className="flex gap-3 pt-4 border-t">
                 <button type="submit" className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-teal-700 shadow-md transition-colors flex justify-center items-center gap-2">
                   <Plus size={18}/> إنشاء الحساب
                 </button>
                 <button type="button" onClick={()=>setShowAddModal(false)} className="px-6 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-bold text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors">إلغاء</button>
               </div>
            </form>
          </div>
        </div>
      )
  );
}
