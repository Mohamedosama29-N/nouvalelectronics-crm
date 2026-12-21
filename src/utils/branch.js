// @ts-check
// 🏷️ «بدون فرع» + «مخزن طلبات قطع الغيار»
//
// NO_BRANCH: قيمة الفرع للموظف اللي مالوش فرع مخصص خالص. اتعملت قيمة صريحة (مش فاضية)
// لأن الكود في أماكن كتير بيعمل `assignedWarehouseId || 'main'` — لو كانت فاضية الموظف
// كان هيتحسب على المخزن الرئيسي ويشوف بياناته. بالقيمة دي أي فلترة بالفرع بترجع فاضية.
export const NO_BRANCH = '__none__';
export const NO_BRANCH_LABEL = 'بدون فرع';
export const hasNoBranch = (user) => (user?.assignedWarehouseId || '') === NO_BRANCH;

/**
 * 🆕 صلاحية «يشوف المخزن الرئيسي» (لوحدها): الموظف اللي مالوش فرع يشوف بيانات المخزن الرئيسي
 * (مخزون وفواتير وتذاكر) — عرض بس. فرعه بيفضل «بدون فرع»، فمايقدرش يبيع أو يصرف قطع من المخزن:
 * لازم طلب تحويل (mustRequestParts في partsRules.js، ومتطبّقة على السيرفر).
 * دي المخزن اللي «بيشوفه»؛ أي كتابة (فاتورة، تذكرة، صرف) بتفضل على assignedWarehouseId الحقيقي.
 */
export const canViewMain = (user) => hasNoBranch(user) && user?.permissions?.viewMainWarehouse === true;
export const viewWarehouseOf = (user) => (canViewMain(user) ? 'main' : (user?.assignedWarehouseId || 'main'));

// المخزن اللي بيستقبل طلبات قطع الغيار من الموظفين اللي «مالهمش مخزن» (إعداد عام:
// settings/general.partsRequestWarehouseId — الافتراضي المخزن الرئيسي). App.jsx بيحدّثه أول
// ما الإعدادات تتحمّل، والباقي بيقرأه بشكل متزامن.
let partsSource = 'main';
let partsSourceName = 'المخزن الرئيسي';
export const setPartsSourceWarehouse = (id, name = '') => {
  partsSource = id && id !== NO_BRANCH ? String(id) : 'main';
  partsSourceName = name || (partsSource === 'main' ? 'المخزن الرئيسي' : partsSource);
};
export const getPartsSourceWarehouse = () => partsSource;
/** اسم مخزن الطلبات للرسايل («مخزن بدر» مثلاً) */
export const getPartsSourceName = () => (partsSource === 'main' || /^مخزن|^المخزن/.test(partsSourceName) ? partsSourceName : `مخزن ${partsSourceName}`);
