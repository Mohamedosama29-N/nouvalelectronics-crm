// @ts-check
// 🏷️ «بدون فرع» + «مخزن طلبات قطع الغيار»
//
// NO_BRANCH: قيمة الفرع للموظف اللي مالوش فرع مخصص خالص. اتعملت قيمة صريحة (مش فاضية)
// لأن الكود في أماكن كتير بيعمل `assignedWarehouseId || 'main'` — لو كانت فاضية الموظف
// كان هيتحسب على المخزن الرئيسي ويشوف بياناته. بالقيمة دي أي فلترة بالفرع بترجع فاضية.
export const NO_BRANCH = '__none__';
export const NO_BRANCH_LABEL = 'بدون فرع';
export const hasNoBranch = (user) => (user?.assignedWarehouseId || '') === NO_BRANCH;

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
