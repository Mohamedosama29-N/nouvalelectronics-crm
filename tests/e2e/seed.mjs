// 🧪 بيانات تجريبية لاختبارات المتصفح (داتا بيز محلية منفصلة — عمرها ما بتلمس بياناتك الحقيقية)
// المستخدمين كلهم باسورد Test#1234: admin / cashier / tech (بدون فرع، مالوش مخزن) / wh (الرئيسي) / badr (مسؤول مخزن بدر)
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { createLocalClient } = await import(`${ROOT}/server/sqliteLocal.js`);
const { ensureSchema, importDocs } = await import(`${ROOT}/server/dbCore.js`);
const { hashPassword } = await import(`${ROOT}/server/session.js`);
const { tsFromMillis } = await import(`${ROOT}/src/firebase/turso/wire.js`);
const { buildInventorySearchTokens } = await import(`${ROOT}/src/utils/search.js`);
const roles = await import(`${ROOT}/src/constants/roles.js`);
const DB = process.argv[2] || path.join(ROOT, 'tests/e2e/.e2e.db');
try { rmSync(DB); } catch { /* */ }
const c = createLocalClient(DB);
await ensureSchema(c);
const now = Date.now();
const ts = (ms) => tsFromMillis(ms);
const perms = (role, extra = {}) => ({ ...(roles.ROLE_DEFAULT_PERMISSIONS[role] || {}), ...extra });
const emp = (id, name, email, role, wh, extra = {}) => ({ path: `employees/${id}`, data: { name, email, role, assignedWarehouseId: wh, permissions: perms(role, extra), permsVersion: 2, salary: 8000, pass: hashPassword('Test#1234'), isDisabled: false, createdAt: ts(now) } });
const inv = (id, name, serial, wh, qty, price, cost) => ({ path: `inventory/${id}`, data: { name, serialNumber: serial, warehouseId: wh, quantity: qty, price, cost, minStock: 2, isDeleted: false, category: 'قطع غيار', searchTokens: buildInventorySearchTokens({ name, serialNumber: serial }), createdAt: ts(now - 86400000 * 30) } });
await importDocs(c, [
  { path: 'settings/general', data: { companyName: 'Nouval Test', partsRequestWarehouseId: 'badr', taxRate: 14, installationFees: [{ id: 'f1', label: 'فك وتركيب', value: 150 }, { id: 'f2', label: 'زيارة منزلية', value: 100 }], technicians: ['فني أحمد', 'فني محمود'], maintenanceCenters: ['مركز المعادي'], ticketSLA: {} } },
  { path: 'warehouses/main', data: { name: 'المخزن الرئيسي' } },
  { path: 'warehouses/b1', data: { name: 'فرع المعادي' } },
  { path: 'warehouses/badr', data: { name: 'بدر' } },
  emp('badrmgr', 'مسؤول مخزن بدر', 'badr@test.local', 'warehouse_manager', 'badr', { viewTransfers: true }),
  inv('i6', 'موتور غسالة', '4403', 'badr', 4, 900, 600),
  { path: 'tickets/t1', data: { ticketNumber: 'TKT-1001', customerName: 'محمد أسامة', customerPhone: '01000791174', status: 'waiting_spare_parts', spareParts: [], history: [], totalCost: 0, totalPaid: 0, createdAt: ts(now - 86400000 * 2), updatedAt: ts(now - 86400000), partsHold: { status: 'waiting', waitingIds: ['r1'], transferIds: ['r1'] } } },
  { path: 'transfers/r1', data: { purpose: 'ticket', ticketId: 't1', ticketNumber: 'TKT-1001', targetLabel: 'تذكرة #TKT-1001', fromWarehouseId: 'badr', toWarehouseId: '__consume__', serialNumber: '4403', itemName: 'موتور غسالة', requestedQty: 1, items: [{ inventoryId: 'i6', serialNumber: '4403', itemName: 'موتور غسالة', price: 900, requestedQty: 1 }], status: 'pending', priority: 'high', requestedBy: 'فني بدون مخزن', requestedById: 'tech', createdAt: ts(now - 86400000 * 2 - 3600000 * 3), log: [] } },
  { path: 'transfers/r2', data: { purpose: 'ticket', ticketId: 'gone', ticketNumber: 'TKT-0999', targetLabel: 'تذكرة #TKT-0999', fromWarehouseId: 'badr', toWarehouseId: '__consume__', serialNumber: '4403', itemName: 'موتور غسالة', requestedQty: 1, items: [{ inventoryId: 'i6', serialNumber: '4403', itemName: 'موتور غسالة', price: 900, requestedQty: 1 }], status: 'pending', priority: 'high', requestedBy: 'فني بدون مخزن', requestedById: 'tech', createdAt: ts(now - 3600000 * 3), log: [] } },
  { path: 'transfers/r3', data: { fromWarehouseId: 'main', toWarehouseId: 'b1', serialNumber: '920', itemName: 'غطاء غلاية', requestedQty: 2, items: [{ inventoryId: 'i1', serialNumber: '920', itemName: 'غطاء غلاية', requestedQty: 2 }], status: 'pending', priority: 'normal', requestedBy: 'كاشير المعادي', requestedById: 'cashier', createdAt: ts(now - 1800000), log: [] } },
  emp('admin', 'مدير النظام', 'admin@test.local', 'admin', 'main'),
  emp('cashier', 'كاشير المعادي', 'cashier@test.local', 'sales', 'b1', { viewPOS: true, makeSale: true, viewCustomers: true, viewInvoices: true }),
  emp('tech', 'فني بدون مخزن', 'tech@test.local', 'technician', '__none__', { requestPartsOnly: true, viewCustomers: false, viewTransfers: true, viewPOS: true, makeSale: true, manageTickets: true, viewTickets: true }),
  // 🆕 «بدون فرع»: مركز صيانة (بيشوف تذاكر مركزه) + موظف معاه «يشوف المخزن الرئيسي»
  { ...emp('center', 'احمد علي', 'center@test.local', 'maintenance_center', '__none__', { viewTickets: true }), data: { ...emp('center', 'احمد علي', 'center@test.local', 'maintenance_center', '__none__', { viewTickets: true }).data, maintenanceCenter: 'مركز المعادي' } },
  emp('nbmain', 'موظف بدون فرع', 'nbmain@test.local', 'sales', '__none__', { viewMainWarehouse: true, viewPOS: true, viewInvoices: true, viewInventory: true, manageTickets: true, viewTickets: true }),
  { path: 'tickets/t2', data: { ticketNumber: 'TKT-1002', customerName: 'عميل المركز', customerPhone: '01011112222', status: 'pending', assignedCenter: 'b1', assignedMaintenanceCenter: 'مركز المعادي', spareParts: [], history: [], totalCost: 0, totalPaid: 0, createdAt: ts(now - 86400000), updatedAt: ts(now - 3600000) } },
  { path: 'transactions/s1', data: { type: 'sell', invoiceNumber: 'INV-MAIN-1', warehouseId: 'main', customerName: 'عميل الرئيسي', finalTotal: 500, totalPaid: 500, remaining: 0, paymentStatus: 'paid', paymentMethod: 'cash', items: [{ name: 'غطاء غلاية', serialNumber: '920', quantity: 1, price: 500 }], timestamp: ts(now - 86400000 * 3) } },
  emp('wh', 'أمين المخزن الرئيسي', 'wh@test.local', 'main_warehouse_manager', 'main'),
  inv('i1', 'غطاء غلاية', '920', 'main', 10, 120, 60),
  inv('i2', 'موتور غسالة', '4403', 'main', 5, 900, 600),
  inv('i3', 'فرشة كبيرة', '4403A', 'main', 8, 75, 30),
  inv('i4', 'موتور غسالة', '4403', 'b1', 2, 900, 600),
  inv('i5', 'كارت تكييف', 'AC-77', 'b1', 3, 1500, 1000),
  { path: 'customers/c1', data: { name: 'محمد أسامة', phone: '01000791174', createdAt: ts(now - 86400000 * 10) } },
  { path: 'products/p1', data: { name: 'غلاية' } },
  { path: 'models/m1', data: { productId: 'p1', name: 'غلاية 2 لتر' } },
  { path: 'mainFaultCodes/mf1', data: { modelId: 'm1', code: 'PL03', description: 'أجزاء خارجية' } },
  { path: 'subFaultCodes/sf1', data: { mainFaultId: 'mf1', code: 'PL0302', description: 'كسر الغطاء', productCode: 'غطاء الغلاية -920' } },
]);
console.log('seeded', DB);
