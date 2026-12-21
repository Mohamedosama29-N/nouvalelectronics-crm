import React from 'react';
import { Shield, X } from 'lucide-react';
import { USER_ROLES } from '../../constants/roles';
import { pendingActionConflicts, OPT_OUT } from '../../utils/permissions';

// مودال صلاحيات الموظف
// (اتفصل من EnhancedUserManagement.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function UserPermissionsModal({ ctx }) {
  const {
    handleCopyPermissions, handleSavePermissions, permissionsByCategory, permissionsUser, setPermissionsUser, setShowPermissionsModal, showPermissionsModal, usersList,
  } = ctx;
  return (
    showPermissionsModal && permissionsUser && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 w-full max-w-5xl shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="font-black text-xl text-slate-800 dark:text-white flex items-center gap-2">
                <Shield className="text-teal-600"/> إدارة صلاحيات {permissionsUser.name}
              </h3>
              <button onClick={() => setShowPermissionsModal(false)} className="text-slate-400 hover:text-rose-600">
                <X size={24}/>
              </button>
            </div>

            {/* 🆕 نسخ الصلاحيات من موظف تاني - كانت الدالة موجودة في الكود
                من قبل بس مش متوصّلة بأي زرار خالص، ميزة كانت ضايعة تمامًا */}
            <div className="mb-6 bg-teal-50/50 dark:bg-teal-900/10 border border-teal-100 dark:border-teal-900/40 rounded-xl p-4 flex flex-wrap items-center gap-3">
              <label className="text-xs font-bold text-teal-700 dark:text-teal-400 shrink-0">نسخ الصلاحيات من موظف آخر:</label>
              <select
                className="flex-1 min-w-[200px] border border-teal-200 dark:border-teal-800 p-2 rounded-lg text-sm bg-white dark:bg-slate-900"
                defaultValue=""
                onChange={e => { if (e.target.value) { handleCopyPermissions(e.target.value); e.target.value = ''; } }}
              >
                <option value="">-- اختر موظف --</option>
                {usersList.filter(u => u.id !== permissionsUser.id).map(u => (
                  <option key={u.id} value={u.id}>{u.name} ({USER_ROLES.find(r => r.key === u.role)?.label || u.role})</option>
                ))}
              </select>
            </div>
            
            {/* 🔐 صلاحيات كانت مقفولة على الورق بس (مش متشيّكة) والموظف بيستخدمها فعلاً — هتتقفل بجد أول ما تحفظ */}
            {(() => {
              const conflicts = pendingActionConflicts(permissionsUser.permissions || {}, permissionsUser.permsVersion);
              if (!conflicts.length) return null;
              return (
                <div className="mb-6 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-xl p-4 text-sm">
                  <p className="font-bold text-rose-700 dark:text-rose-300 mb-1">انتبه قبل الحفظ</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mb-2">
                    الصلاحيات دي مقفولة عند {permissionsUser.name} بس كانت شغالة معاه لأن السيستم مكانش بيشيّكها. من التحديث ده بقت بتتطبق فعلاً، فأول ما تحفظ هتتقفل عليه:
                  </p>
                  <p className="text-xs font-bold mb-3">{conflicts.map(c => c.label).join('، ')}</p>
                  <button type="button" className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold"
                    onClick={() => setPermissionsUser({ ...permissionsUser, permissions: { ...permissionsUser.permissions, ...Object.fromEntries(conflicts.map(c => [c.key, true])) } })}>
                    سيبهاله مفتوحة (فعّلهم)
                  </button>
                </div>
              );
            })()}

            {/* 🔑 حدود أدق للموظف (فاضي = من غير حد) */}
            <div className="mb-6 bg-amber-50/60 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-xl p-4 grid sm:grid-cols-3 gap-3">
              <h5 className="sm:col-span-3 font-bold text-amber-700 dark:text-amber-300 text-sm">حدود إضافية</h5>
              <label className="text-xs font-bold">أقصى خصم في الكاشير %
                <input type="number" min="0" max="100" aria-label="أقصى خصم" className="mt-1 w-full border border-slate-200 dark:border-slate-700 rounded-lg p-2 bg-white dark:bg-slate-900"
                  value={permissionsUser.limits?.maxDiscountPercent ?? ''} onChange={(e) => setPermissionsUser({ ...permissionsUser, limits: { ...(permissionsUser.limits || {}), maxDiscountPercent: e.target.value === '' ? '' : Number(e.target.value) } })} />
              </label>
              <label className="text-xs font-bold">مسموح بالدخول من الساعة
                <input type="time" aria-label="الدخول من" className="mt-1 w-full border border-slate-200 dark:border-slate-700 rounded-lg p-2 bg-white dark:bg-slate-900"
                  value={permissionsUser.limits?.workFrom || ''} onChange={(e) => setPermissionsUser({ ...permissionsUser, limits: { ...(permissionsUser.limits || {}), workFrom: e.target.value } })} />
              </label>
              <label className="text-xs font-bold">لحد الساعة
                <input type="time" aria-label="الدخول لحد" className="mt-1 w-full border border-slate-200 dark:border-slate-700 rounded-lg p-2 bg-white dark:bg-slate-900"
                  value={permissionsUser.limits?.workTo || ''} onChange={(e) => setPermissionsUser({ ...permissionsUser, limits: { ...(permissionsUser.limits || {}), workTo: e.target.value } })} />
              </label>
              <p className="sm:col-span-3 text-[11px] text-slate-500">الحدود دي مش بتنطبق على مدير النظام. مواعيد الدخول بتتفحص وقت تسجيل الدخول.</p>
            </div>

            <div className="space-y-6">
              {Object.entries(permissionsByCategory).map(([category, perms]) => (
                <div key={category} className="mb-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-700 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b">
                    <h5 className="font-bold text-teal-700 dark:text-teal-400">{category}</h5>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const newPermissions = { ...permissionsUser.permissions };
                          perms.forEach(p => {
                            newPermissions[p.key] = true;
                          });
                          setPermissionsUser({ ...permissionsUser, permissions: newPermissions });
                        }}
                        className="text-xs text-teal-600 hover:text-teal-800 font-bold"
                      >
                        تحديد الكل
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const newPermissions = { ...permissionsUser.permissions };
                          perms.forEach(p => {
                            newPermissions[p.key] = false;
                          });
                          setPermissionsUser({ ...permissionsUser, permissions: newPermissions });
                        }}
                        className="text-xs text-slate-500 hover:text-slate-700 font-bold"
                      >
                        إلغاء الكل
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                     {perms.map(p => (
                        <label 
                          key={p.key} 
                          className={`flex items-center gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${permissionsUser.permissions?.[p.key] ? 'border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-900/30' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                          title={p.label}
                        >
                           <input 
                             type="checkbox" 
                             className="w-4 h-4 accent-teal-600" 
                             checked={OPT_OUT.has(p.key) ? permissionsUser.permissions?.[p.key] !== false : (permissionsUser.permissions?.[p.key] || false)} 
                             onChange={e => setPermissionsUser({
                               ...permissionsUser, 
                               permissions: {
                                 ...permissionsUser.permissions, 
                                 [p.key]: e.target.checked
                               }
                             })} 
                           />
                           <span className="text-xs font-bold line-clamp-2">{p.label}</span>
                        </label>
                     ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3 pt-4 border-t mt-6">
              <button
                onClick={handleSavePermissions}
                className="flex-1 bg-teal-600 text-white py-3 rounded-xl font-bold hover:bg-teal-700"
              >
                حفظ الصلاحيات
              </button>
              <button
                onClick={() => setShowPermissionsModal(false)}
                className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 py-3 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )
  );
}
