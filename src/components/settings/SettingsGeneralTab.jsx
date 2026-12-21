import React from 'react';
import { AISettingsCard } from '../ai/AISettingsCard';

// تبويب الإعدادات العامة
// (اتفصل من SettingsManager.jsx — نفس الكود بالظبط، والبيانات والدوال بتيجي من الشاشة الأم في ctx)
/** @param {Record<string, any>} props */
export function SettingsGeneralTab({ ctx }) {
  const {
    activeTab, appUser, handleLogoChange, logoPreview, setLocalSettings, settings, whList,
  } = ctx;
  return (
    activeTab === 'general' && (appUser.permissions?.editSystemSettings || appUser.role === 'admin') && (
          <div className="space-y-6 max-w-3xl">
            <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">اسم النظام</label>
                <input 
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" 
                  value={settings.systemName || ''}
                  onChange={e => setLocalSettings({...settings, systemName: e.target.value})}
                  placeholder="مثال: نوڤال ERP"
                />
              </div>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">اسم المتجر</label>
                <input 
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" 
                  value={settings.storeName || ''}
                  onChange={e => setLocalSettings({...settings, storeName: e.target.value})}
                  placeholder="مثال: نوڤال للإلكترونيات"
                />
              </div>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">رقم خدمة العملاء (بيظهر في الإيصال وصفحة التتبع)</label>
                <input dir="ltr"
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                  value={settings.storePhone || ''}
                  onChange={e => setLocalSettings({...settings, storePhone: e.target.value})}
                  placeholder="مثال: 19xxx أو 010xxxxxxxx"
                />
              </div>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">نسبة الضريبة %</label>
                <input 
                  type="number"
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" 
                  value={settings.taxRate ?? 14}
                  onChange={e => setLocalSettings({...settings, taxRate: Number(e.target.value)})}
                />
              </div>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">مخزن طلبات قطع الغيار (للموظفين اللي «مالهمش مخزن»)</label>
                <select
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 bg-slate-50 dark:bg-slate-900"
                  value={settings.partsRequestWarehouseId || 'main'}
                  onChange={e => setLocalSettings({...settings, partsRequestWarehouseId: e.target.value})}
                >
                  {whList.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <p className="text-[11px] text-slate-500 mt-2">الطلبات بتروح للمخزن ده، ومسؤوله (أو الأدمن) هو اللي يوافق أو يرفض.</p>
              </div>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">شعار الفاتورة</label>
                <div className="flex items-center gap-3">
                  <input 
                    type="file"
                    accept="image/*"
                    onChange={handleLogoChange}
                    className="hidden"
                    id="logoUpload"
                  />
                  <button
                    onClick={() => document.getElementById('logoUpload').click()}
                    className="bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 px-4 py-2 rounded-lg text-sm font-bold hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors"
                  >
                    اختيار صورة
                  </button>
                  {logoPreview && (
                    <img src={logoPreview} alt="Logo" className="h-10 w-auto rounded border" />
                  )}
                </div>
              </div>
            </div>
            
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">تذييل الفاتورة</label>
              <textarea 
                rows={3}
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800" 
                value={settings.footerText || ''}
                onChange={e => setLocalSettings({...settings, footerText: e.target.value})}
                placeholder="شكراً لتعاملكم معنا..."
              />
            </div>

            {/* ✨ ميزة جديدة: رابط خدمة إرسال البريد الإلكتروني */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">رابط خدمة إرسال البريد الإلكتروني (Webhook)</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                مطلوب عشان زرار "إرسال بالبريد" في الفاتورة يشتغل فعليًا. تقدر تستخدم EmailJS أو Zapier أو Make لإنشاء الرابط ده.
              </p>
              <input
                type="url"
                placeholder="https://api.emailjs.com/... أو أي رابط Webhook لإرسال البريد"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={settings.emailWebhookUrl || ''}
                onChange={e => setLocalSettings({...settings, emailWebhookUrl: e.target.value})}
              />
            </div>

            {/* 🆕 التقرير اليومي المجدول تلقائيًا (يحتاج نشر functions/reports/dailySummary.js) */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">مستلمو التقرير اليومي التلقائي</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                إيميلات مفصولة بفاصلة، هتوصلهم ملخص يومي (المبيعات، التذاكر الجديدة) كل يوم الساعة 8 صباحًا. يحتاج رابط الـ Webhook فوق مضبوط.
              </p>
              <input
                type="text"
                placeholder="admin@example.com, manager@example.com"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={(settings.dailyReportRecipients || []).join(', ')}
                onChange={e => setLocalSettings({
                  ...settings,
                  dailyReportRecipients: e.target.value.split(',').map(s => s.trim()).filter(Boolean)
                })}
              />
            </div>

            {/* ✨ ميزة جديدة: تنبيهات النواقص التلقائية */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400">تنبيهات النواقص التلقائية</label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={settings.lowStockAlerts?.enabled || false}
                    onChange={e => setLocalSettings({
                      ...settings,
                      lowStockAlerts: { ...(settings.lowStockAlerts || {}), enabled: e.target.checked }
                    })}
                  />
                  <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                لما تفعّلها، النظام هيبعت قائمة النواقص تلقائيًا لرابط (Webhook) تحدده — تقدر تربطه بخدمة زي Zapier أو Make أو n8n عشان توصّل الرسالة بريد إلكتروني أو واتساب.
                ملحوظة: بما إن التطبيق ده يعمل من المتصفح، الإرسال بيحصل لما حد يفتح شاشة "النواقص" وعدّى الوقت المحدد من آخر إرسال — مش سيرفر شغال 24 ساعة.
              </p>
              <input
                type="url"
                placeholder="https://hooks.zapier.com/... أو أي رابط Webhook"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800 mb-3"
                value={settings.lowStockAlerts?.webhookUrl || ''}
                onChange={e => setLocalSettings({
                  ...settings,
                  lowStockAlerts: { ...(settings.lowStockAlerts || {}), webhookUrl: e.target.value }
                })}
              />
              <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">إرسال كل كام ساعة</label>
              <input
                type="number"
                min="1"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={settings.lowStockAlerts?.frequencyHours || 24}
                onChange={e => setLocalSettings({
                  ...settings,
                  lowStockAlerts: { ...(settings.lowStockAlerts || {}), frequencyHours: Number(e.target.value) || 24 }
                })}
              />
            </div>

            {/* ✨ ميزة جديدة: إشعار العميل عند تغيير حالة تذكرته */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400">إشعار العميل عند تغيير حالة التذكرة</label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={settings.ticketNotifications?.enabled || false}
                    onChange={e => setLocalSettings({
                      ...settings,
                      ticketNotifications: { ...(settings.ticketNotifications || {}), enabled: e.target.checked }
                    })}
                  />
                  <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                لما تفعّلها، أي تغيير في حالة تذكرة صيانة (مثلاً "جاهزة للاستلام") هيبعت طلب لرابط Webhook تحدده هنا، تقدر تربطه بخدمة زي Zapier أو Make عشان توصّل SMS أو رسالة واتساب للعميل تلقائيًا.
              </p>
              <input
                type="url"
                placeholder="https://hooks.zapier.com/... أو أي رابط Webhook"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={settings.ticketNotifications?.webhookUrl || ''}
                onChange={e => setLocalSettings({
                  ...settings,
                  ticketNotifications: { ...(settings.ticketNotifications || {}), webhookUrl: e.target.value }
                })}
              />
            </div>

            {/* ✨ ميزة جديدة: تنبيه اقتراب انتهاء الضمان */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <label className="block text-xs font-bold text-teal-600 dark:text-teal-400">تنبيه اقتراب انتهاء الضمان</label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={settings.warrantyAlerts?.enabled || false}
                    onChange={e => setLocalSettings({
                      ...settings,
                      warrantyAlerts: { ...(settings.warrantyAlerts || {}), enabled: e.target.checked }
                    })}
                  />
                  <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                لما تفعّلها، هتقدر تشوف وترسل تنبيهات للمنتجات اللي ضمانها قرّب يخلص من شاشة "تنبيهات الضمان" (تحت التقارير)، بنفس أسلوب تنبيهات النواقص.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="url"
                  placeholder="رابط Webhook"
                  className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                  value={settings.warrantyAlerts?.webhookUrl || ''}
                  onChange={e => setLocalSettings({
                    ...settings,
                    warrantyAlerts: { ...(settings.warrantyAlerts || {}), webhookUrl: e.target.value }
                  })}
                />
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">التنبيه قبل الانتهاء بكام يوم</label>
                  <input
                    type="number"
                    min="1"
                    className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                    value={settings.warrantyAlerts?.daysBeforeExpiry || 30}
                    onChange={e => setLocalSettings({
                      ...settings,
                      warrantyAlerts: { ...(settings.warrantyAlerts || {}), daysBeforeExpiry: Number(e.target.value) || 30 }
                    })}
                  />
                </div>
              </div>
            </div>

            {/* ✨ ميزة جديدة: تسجيل خروج تلقائي بعد فترة خمول */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">تسجيل الخروج التلقائي بعد الخمول (بالدقائق)</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                مفيد لو الأجهزة (زي الكاشير) مشتركة بين أكتر من موظف - يمنع بقاء الجلسة مفتوحة لو حد نسي يعمل تسجيل خروج. اكتب 0 لتعطيل هذه الميزة.
              </p>
              <input
                type="number"
                min="0"
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={settings.autoLogoutMinutes ?? 30}
                onChange={e => setLocalSettings({...settings, autoLogoutMinutes: Number(e.target.value) || 0})}
              />
            </div>

            {/* 🕘 مواعيد الدوام (للحضور والانصراف) */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">مواعيد الدوام (لحساب التأخير في الحضور والانصراف)</label>
              <div className="grid grid-cols-3 gap-3 text-[11px] text-slate-500">
                {/** @type {any[][]} */ ([['start', 'بداية الدوام', 'time', '09:00'], ['end', 'نهاية الدوام', 'time', '17:00'], ['grace', 'سماح (دقيقة)', 'number', 15]]).map(([k, l, type, def]) => (
                  <label key={k} className="flex flex-col gap-1">{l}
                    <input type={type} disabled={appUser?.role !== 'admin'}
                      className="border-2 border-slate-100 dark:border-slate-700 p-2 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 outline-none focus:border-teal-500"
                      value={settings.attendance?.[k] ?? def}
                      onChange={e => setLocalSettings({ ...settings, attendance: { ...(settings.attendance || {}), [k]: type === 'number' ? Number(e.target.value) || 0 : e.target.value } })} />
                  </label>
                ))}
              </div>
            </div>

            {/* 🤖 الذكاء الاصطناعي */}
            <AISettingsCard settings={settings} setLocalSettings={setLocalSettings} isAdmin={appUser?.role === 'admin'} />

            {/* 🔒 قفل الفترات المحاسبية */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">قفل الفترة المحاسبية حتى تاريخ</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                أي فاتورة أو مصروف تاريخه قبل (أو في) التاريخ ده مينفعش يتعدّل أو يتحذف أو تتسجل عليه دفعات. سيبه فاضي لتعطيل القفل.
              </p>
              <input
                type="date"
                disabled={appUser?.role !== 'admin'}
                className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-teal-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                value={settings.accountingLockDate || ''}
                onChange={e => setLocalSettings({...settings, accountingLockDate: e.target.value})}
              />
            </div>

            {/* ✨ ميزة جديدة: تتبع SLA للتذاكر */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
              <label className="block text-xs font-bold text-teal-600 dark:text-teal-400 mb-2">مهلة حل التذكرة المستهدفة (SLA) - بالساعات</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                لو التذكرة عدّت المدة دي من وقت إنشائها من غير ما توصل لحالة نهائية (تسليم/إغلاق)، هتتحسب "متأخرة" في شاشة التذاكر.
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-rose-500 mb-1">أولوية عالية</label>
                  <input
                    type="number" min="1"
                    className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-rose-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                    value={settings.ticketSLA?.high ?? 4}
                    onChange={e => setLocalSettings({...settings, ticketSLA: { ...(settings.ticketSLA || {}), high: Number(e.target.value) || 1 }})}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-500 mb-1">أولوية متوسطة</label>
                  <input
                    type="number" min="1"
                    className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-amber-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                    value={settings.ticketSLA?.medium ?? 24}
                    onChange={e => setLocalSettings({...settings, ticketSLA: { ...(settings.ticketSLA || {}), medium: Number(e.target.value) || 1 }})}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-emerald-500 mb-1">أولوية منخفضة</label>
                  <input
                    type="number" min="1"
                    className="w-full border-2 border-slate-100 dark:border-slate-700 p-3 rounded-xl font-bold outline-none focus:border-emerald-500 transition-all bg-slate-50 dark:bg-slate-900 focus:bg-white dark:focus:bg-slate-800"
                    value={settings.ticketSLA?.low ?? 72}
                    onChange={e => setLocalSettings({...settings, ticketSLA: { ...(settings.ticketSLA || {}), low: Number(e.target.value) || 1 }})}
                  />
                </div>
              </div>
            </div>
          </div>
        )
  );
}
