import React from 'react';
import { UserCog, X } from 'lucide-react';
import { ROLE_DEFAULT_PERMISSIONS, USER_ROLES } from '../../constants/roles';
import { NO_BRANCH, NO_BRANCH_LABEL } from '../../utils/branch';

// مودال تعديل موظف
// (اتفصل من EnhancedUserManagement.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function UserEditModal({ ctx }) {
  const {
    appUser, departments, editingUser, handleUpdateUser, maintenanceCenterNames, setEditingUser, warehouses,
  } = ctx;
  return (
    editingUser && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 w-full max-w-5xl shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl text-slate-800 dark:text-white flex items-center gap-2">
                <UserCog className="text-teal-600"/> إعدادات الموظف
              </h3>
              <button onClick={() => setEditingUser(null)} className="text-slate-400 hover:text-rose-600">
                <X size={24}/>
              </button>
            </div>
            <form onSubmit={handleUpdateUser} className="space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">اسم الموظف</label>
                     <input 
                       required 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={editingUser.name} 
                       onChange={e=>setEditingUser({...editingUser, name:e.target.value})} 
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">البريد الإلكتروني</label>
                     <input 
                       type="email"
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={editingUser.email || ''} 
                       disabled={appUser.role !== 'admin'}
                       dir="ltr"
                       onChange={e=>setEditingUser({...editingUser, email:e.target.value})}
                     />
                  </div>
                  {appUser.role === 'admin' && (
                    <div>
                       <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">كلمة سر جديدة (سيبها فاضية لو مش عايز تغيّرها)</label>
                       <input
                         type="text"
                         autoComplete="new-password"
                         className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
                         placeholder="6 حروف على الأقل"
                         dir="ltr"
                         value={editingUser.newPass || ''}
                         onChange={e=>setEditingUser({...editingUser, newPass:e.target.value})}
                       />
                    </div>
                  )}
                  <div>
                     <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">رقم الهاتف</label>
                     <input 
                       className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold font-mono bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                       value={editingUser.phone || ''} 
                       onChange={e=>setEditingUser({...editingUser, phone:e.target.value})} 
                       dir="ltr" 
                     />
                  </div>
               </div>
               
               <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-700">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الرتبة</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-white dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.role} 
                      onChange={e => {
                        const newRole = e.target.value;
                        const defaultPermissions = ROLE_DEFAULT_PERMISSIONS[newRole] || {};
                        setEditingUser({ 
                          ...editingUser, 
                          role: newRole,
                          permissions: defaultPermissions
                        });
                      }}
                    >
                       {USER_ROLES.map(role => (
                         <option key={role.key} value={role.key}>{role.label}</option>
                       ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الفرع المخصص</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-white dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.assignedWarehouseId} 
                      onChange={e=>setEditingUser({...editingUser, assignedWarehouseId:e.target.value})}
                    >
                       {warehouses.filter(w => w.id !== NO_BRANCH).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                       <option value={NO_BRANCH}>{NO_BRANCH_LABEL} — مش تابع لأي فرع</option>
                    </select>
                    {editingUser.assignedWarehouseId === NO_BRANCH && (
                      <>
                        <label className="mt-2 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input type="checkbox" className="w-4 h-4 accent-teal-600"
                            checked={!!editingUser.permissions?.viewMainWarehouse}
                            onChange={e => setEditingUser({...editingUser, permissions: {...(editingUser.permissions || {}), viewMainWarehouse: e.target.checked}})} />
                          يشوف بيانات المخزن الرئيسي (عرض بس)
                        </label>
                        <p className="text-[11px] text-amber-600 mt-1">{editingUser.permissions?.viewMainWarehouse
                          ? 'هيشوف مخزون وفواتير وتذاكر المخزن الرئيسي، بس مايقدرش يبيع أو يصرف قطع منه — أي قطعة لازم طلب تحويل.'
                          : 'مش هيشوف مخزون أو مبيعات أي فرع (هيشوف التذاكر اللي عليه بس). أي قطعة غيار لازم يطلبها بطلب تحويل.'}</p>
                      </>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">مركز الصيانة (لبوابة المركز)</label>
                    <select className="w-full border p-3 rounded-xl font-bold bg-white dark:bg-slate-900 outline-none focus:border-teal-500"
                      value={editingUser.maintenanceCenter || ''} onChange={e=>setEditingUser({...editingUser, maintenanceCenter:e.target.value})}>
                      <option value="">— مش تابع لمركز —</option>
                      {maintenanceCenterNames.map(n=><option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">القسم</label>
                    <select 
                      className="w-full border p-3 rounded-xl font-bold bg-white dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.department || ''} 
                      onChange={e=>setEditingUser({...editingUser, department: e.target.value})}
                    >
                       <option value="">-- اختر القسم --</option>
                       {departments.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
               </div>

               <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">المسمى الوظيفي</label>
                    <input 
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.jobTitle || ''} 
                      onChange={e=>setEditingUser({...editingUser, jobTitle: e.target.value})} 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تاريخ التعيين</label>
                    <input 
                      type="date"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.hireDate || ''} 
                      onChange={e=>setEditingUser({...editingUser, hireDate: e.target.value})} 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">الراتب</label>
                    <input 
                      type="number"
                      className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500" 
                      value={editingUser.salary || 0} 
                      onChange={e=>setEditingUser({...editingUser, salary: Number(e.target.value)})} 
                    />
                  </div>
               </div>

               <div>
                  <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">ملاحظات</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-200 dark:border-slate-700 p-3 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
                    value={editingUser.notes || ''}
                    onChange={e=>setEditingUser({...editingUser, notes: e.target.value})}
                  />
               </div>
               
               <div className="flex items-center gap-3 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700">
                    <input 
                        type="checkbox" 
                        id="disableUser" 
                        className="w-4 h-4 accent-rose-600" 
                        checked={editingUser.isDisabled || false} 
                        onChange={e => setEditingUser({...editingUser, isDisabled: e.target.checked})} 
                    />
                    <label htmlFor="disableUser" className="text-sm font-bold text-slate-700 dark:text-slate-300 cursor-pointer">تعطيل الحساب (منع الدخول)</label>
               </div>

               <div className="flex gap-3 pt-4 border-t">
                 <button type="submit" className="flex-1 bg-slate-900 dark:bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-black dark:hover:bg-teal-700 transition-colors">حفظ التعديلات</button>
                 <button type="button" onClick={()=>setEditingUser(null)} className="flex-1 bg-slate-100 dark:bg-slate-700 py-3 rounded-xl font-bold text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors">إلغاء</button>
               </div>
            </form>
          </div>
        </div>
      )
  );
}
