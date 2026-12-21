// 📦 القطع المطلوبة للتذكرة (طلبات المخزن + طلبات مركز الصيانة) في شكل سطور موحّدة — للعرض في التذكرة
export const REQ_STATUS = {
  pending: { text: 'مستنية موافقة المخزن', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800', open: true },
  approved: { text: 'اتوافق عليها', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800', open: true },
  shipped: { text: 'اتشحنت للمركز', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800', open: true },
  in_transit: { text: 'في الطريق', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800', open: true },
  received: { text: 'وصلت واتضافت', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800', open: false },
  rejected: { text: 'اترفضت', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800', open: false },
  cancelled: { text: 'اتلغت', cls: 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700', open: false },
};

/** سطور موحّدة من طلبات المخزن وطلبات المركز */
export function requestedPartsRows(transfers = [], centerRequests = [], whName = (id) => id) {
  const rows = [];
  transfers.forEach((t) => {
    const items = Array.isArray(t.items) && t.items.length ? t.items : [{ itemName: t.itemName, serialNumber: t.serialNumber, requestedQty: t.requestedQty, price: t.price }];
    items.forEach((i, k) => rows.push({
      key: `${t.id}:${k}`, name: i.itemName || i.name || '-', serial: i.serialNumber || '', qty: Number(i.requestedQty ?? i.quantity) || 1,
      price: Number(i.price) || 0, status: t.status || 'pending', from: whName(t.fromWarehouseId || 'main'),
      by: t.requestedBy || '', at: t.createdAt, reason: t.rejectReason || t.cancelReason || '',
    }));
  });
  centerRequests.forEach((r) => (r.items || []).forEach((i, k) => rows.push({
    key: `${r.id}:${k}`, name: i.name || '-', serial: i.serialNumber || '', qty: Number(i.qty) || 1, price: Number(i.price) || 0,
    status: r.status || 'pending', from: whName(r.fromWarehouse || 'main'), by: r.requestedBy || '', at: r.createdAt, reason: r.rejectReason || '',
  })));
  // المفتوح الأول، وبعدين الأحدث
  const ms = (x) => x?.toMillis?.() ?? (x?.seconds ? x.seconds * 1000 : new Date(x || 0).getTime());
  return rows.sort((a, b) => (Number(!!REQ_STATUS[b.status]?.open) - Number(!!REQ_STATUS[a.status]?.open)) || (ms(b.at) - ms(a.at)));
}

