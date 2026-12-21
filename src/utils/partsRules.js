// @ts-check
import { NO_BRANCH } from './branch.js';
// 📦 قواعد طلبات قطع الغيار — ملف واحد بتستخدمه الشاشة (src/utils/partsRequest.js) والسيرفر (server/rules.js)
// عشان القاعدة ماتتكتبش في مكانين وتختلف.

/** الموظف «مالوش مخزن»: بيطلب القطع من مخزن الطلبات بدل ما يسحب بنفسه */
// (و«بدون فرع» بيتحسب «مالوش مخزن» تلقائياً — حتى لو معاه «يشوف المخزن الرئيسي»، دي عرض بس)
export const mustRequestParts = (user) => !!user && user.role !== 'admin'
  && (user.permissions?.requestPartsOnly === true || (user.assignedWarehouseId || '') === NO_BRANCH);

/**
 * مين يوافق/يرفض طلب قطع غيار (لتذكرة أو فاتورة)؟
 * الأدمن، أو مسؤول المخزن اللي الطلب خارج منه (مثلاً مسؤول مخزن بدر لو هو مخزن الطلبات):
 * موظف مخصص على نفس المخزن، مش «مالوش مخزن»، ودوره مسؤول مخزن أو معاه صلاحية الموافقة على التحويل.
 * (مسؤول المخزن الرئيسي بيوافق على طلبات المخزن الرئيسي)
 */
export const canApprovePartsRequest = (user, req) => {
  if (!user || !req) return false;
  if (user.role === 'admin') return true;
  if (mustRequestParts(user)) return false;
  const from = req.fromWarehouseId || 'main';
  if (from === 'main' && user.role === 'main_warehouse_manager') return true;
  if ((user.assignedWarehouseId || 'main') !== from) return false;
  return ['main_warehouse_manager', 'warehouse_manager'].includes(user.role) || user.permissions?.approveTransfer === true;
};
