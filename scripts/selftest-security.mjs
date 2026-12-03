// 🧪 تجربة الحماية والوظايف على SQLite محلي: node scripts/selftest-security.mjs
import assert from 'node:assert/strict';
import { handleDbRequest } from '../server/handler.js';
import { handleFnRequest } from '../server/functions.js';
import { runDailyJobs, cairoDayStartMs } from '../server/cron.js';
import { hashPassword, totpCode, verifySession } from '../server/session.js';

const env = { TURSO_DATABASE_URL: 'file::memory:', SESSION_SECRET: 'test-secret-1234567890', TOTP_BYPASS_EMAIL: '' };
Object.assign(process.env, env);
const db = async (body, token) => { const r = await handleDbRequest(body, token ? `Bearer ${token}` : null, env); return { status: r.status, body: JSON.parse(r.body) }; };
const fn = async (name, data, token) => { const r = await handleFnRequest({ name, data }, token ? `Bearer ${token}` : null, env); return { status: r.status, body: JSON.parse(r.body) }; };
const set = (path, data) => ({ type: 'set', path, data });
let passed = 0;
const test = async (name, f) => { try { await f(); passed += 1; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n', e); process.exitCode = 1; } };

// تجهيز: نكتب الموظفين مباشرة (من غير قواعد) كأنهم اتنقلوا
const seed = await handleDbRequest({ op: 'commit', writes: [
  set('employees/adm', { name: 'Admin', email: 'admin@x.com', role: 'admin', pass: hashPassword('admin123'), permissions: {} }),
  set('employees/cash', { name: 'Cashier', email: 'cash@x.com', role: 'sales', pass: 'plain123', permissions: { makeSale: true } }),
  set('employees/mgr', { name: 'HR', email: 'hr@x.com', role: 'warehouse_manager', pass: hashPassword('hr1234'), permissions: { manageUsers: true } }),
  set('employees/off', { name: 'Gone', email: 'off@x.com', role: 'sales', pass: hashPassword('off123'), isDisabled: true }),
  set('inventory/i1', { name: 'Pump', quantity: 5, minStock: 2, isDeleted: false }),
  set('settings/general', { companyName: 'Nouval', emailWebhookUrl: '' }),
  set('ticketRatings/abcdef0123456789', { ticketId: 't1', rated: false }),
  set('publicConfig/booking', { enabled: true }),
] }, null, { ...env, TURSO_API_AUTH: 'off' });
assert.equal(seed.status, 200, seed.body);

console.log('Security self-test');
let admin; let cash; let hr;

await test('login: wrong password, unknown email, disabled account, plain password upgrade', async () => {
  assert.equal((await fn('customLogin', { email: 'cash@x.com', password: 'nope' })).status, 401);
  assert.equal((await fn('customLogin', { email: 'who@x.com', password: 'x' })).status, 401);
  assert.equal((await fn('customLogin', { email: 'off@x.com', password: 'off123' })).status, 403);
  const r = await fn('customLogin', { email: ' CASH@x.com ', password: 'plain123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  cash = r.body.data.session;
  assert.equal(r.body.data.user.name, 'Cashier'); assert.equal(r.body.data.user.pass, undefined);
  assert.equal(verifySession(cash, env).sub, 'cash');
  admin = (await fn('customLogin', { email: 'admin@x.com', password: 'admin123' })).body.data.session;
  hr = (await fn('customLogin', { email: 'hr@x.com', password: 'hr1234' })).body.data.session;
  assert.ok(admin && hr);
});

await test('lockout after 5 wrong attempts', async () => {
  for (let i = 0; i < 5; i += 1) await fn('customLogin', { email: 'hr@x.com', password: 'bad' });
  const r = await fn('customLogin', { email: 'hr@x.com', password: 'hr1234' });
  assert.equal(r.status, 429);
});

await test('no session → no data; forged/expired token rejected', async () => {
  assert.equal((await db({ op: 'query', q: { parent: 'inventory' } })).status, 401);
  assert.equal((await db({ op: 'query', q: { parent: 'inventory' } }, `${cash}x`)).status, 401);
  assert.equal((await db({ op: 'query', q: { parent: 'inventory' } }, cash)).status, 200);
  assert.equal((await db({ op: 'ping' })).status, 200);
});

await test('passwords never leave the server; hidden collections blocked', async () => {
  const r = await db({ op: 'query', q: { parent: 'employees' } }, cash);
  assert.equal(r.body.docs.length, 4);
  assert.ok(r.body.docs.every((d) => !('pass' in d.d)));
  assert.equal((await db({ op: 'query', q: { parent: 'password_resets' } }, admin)).status, 403);
});

await test('privilege escalation blocked; own harmless fields ok', async () => {
  const up = (path, data, t) => db({ op: 'commit', writes: [{ type: 'update', path, data }] }, t);
  assert.equal((await up('employees/cash', { role: 'admin' }, cash)).status, 403);
  assert.equal((await up('employees/cash', { 'permissions.manageUsers': true }, cash)).status, 403);
  assert.equal((await up('employees/cash', { totpEnabled: false }, admin)).status, 403);
  assert.equal((await up('employees/cash', { theme: 'dark' }, cash)).status, 200);
  assert.equal((await up('employees/mgr', { name: 'x' }, cash)).status, 403);
  // مدير المستخدمين (مش أدمن): يعدّل موظف عادي، بس مايعملش أدمن ولا يلمس الأدمن
  assert.equal((await up('employees/cash', { 'permissions.viewPOS': true }, hr)).status, 200);
  assert.equal((await up('employees/cash', { role: 'admin' }, hr)).status, 403);
  assert.equal((await up('employees/adm', { isDisabled: true }, hr)).status, 403);
  assert.equal((await up('settings/general', { companyName: 'Hack' }, cash)).status, 403);
  assert.equal((await up('settings/general', { companyName: 'Nouval 2' }, admin)).status, 200);
});

await test('deletes need permission; bulk deletes need bulk permission', async () => {
  const del = (paths, t) => db({ op: 'commit', writes: paths.map((path) => ({ type: 'delete', path })) }, t);
  assert.equal((await del(['inventory/i1'], cash)).status, 403);
  await db({ op: 'commit', writes: [...Array(30)].map((_, i) => set(`inventory/b${i}`, { i })) }, admin);
  assert.equal((await db({ op: 'commit', writes: [{ type: 'update', path: 'employees/cash', data: { 'permissions.deleteInventoryItem': true } }] }, admin)).status, 200);
  assert.equal((await del(['inventory/b0'], cash)).status, 200);
  assert.equal((await del([...Array(29)].map((_, i) => `inventory/b${i + 1}`), cash)).status, 403);
  assert.equal((await del([...Array(29)].map((_, i) => `inventory/b${i + 1}`), admin)).status, 200);
});

await test('disabled employee is cut off within the request', async () => {
  const t = (await fn('customLogin', { email: 'cash@x.com', password: 'plain123' })).body.data.session;
  await db({ op: 'commit', writes: [{ type: 'update', path: 'employees/cash', data: { isDisabled: true } }] }, admin);
  assert.equal((await db({ op: 'query', q: { parent: 'inventory' } }, t)).status, 401);
  await db({ op: 'commit', writes: [{ type: 'update', path: 'employees/cash', data: { isDisabled: false } }] }, admin);
});

await test('full overwrite of an employee (restore) keeps the password', async () => {
  await db({ op: 'commit', writes: [set('employees/cash', { name: 'Cashier', email: 'cash@x.com', role: 'sales', permissions: {} })] }, admin);
  assert.equal((await fn('customLogin', { email: 'cash@x.com', password: 'plain123' })).status, 200);
});

await test('change own password; 2FA setup → login needs code', async () => {
  assert.equal((await fn('changeMyPassword', { current: 'wrong', next: 'newpass1' }, admin)).status, 401);
  assert.equal((await fn('changeMyPassword', { current: 'admin123', next: 'newpass1' }, admin)).status, 200);
  const s = (await fn('totpSetup', {}, admin)).body.data;
  assert.match(s.uri, /^otpauth:\/\/totp\//);
  assert.equal((await fn('totpEnable', { code: '000000' }, admin)).status, 400);
  assert.equal((await fn('totpEnable', { code: totpCode(s.secret) }, admin)).status, 200);
  const r1 = await fn('customLogin', { email: 'admin@x.com', password: 'newpass1' });
  assert.equal(r1.body.data.needOtp, true); assert.equal(r1.body.data.session, undefined);
  assert.equal((await fn('customLogin', { email: 'admin@x.com', password: 'newpass1', otp: '111111' })).status, 401);
  const r2 = await fn('customLogin', { email: 'admin@x.com', password: 'newpass1', otp: totpCode(s.secret) });
  assert.ok(r2.body.data.session);
  admin = r2.body.data.session;
  const emp = await db({ op: 'get', paths: ['employees/adm'] }, admin);
  assert.equal(emp.body.docs[0].d.totpSecret, undefined); assert.equal(emp.body.docs[0].d.totpEnabled, true);
});

await test('public pages: rating once, booking create only, nothing else', async () => {
  assert.equal((await db({ op: 'get', paths: ['ticketRatings/abcdef0123456789'] })).status, 200);
  assert.equal((await db({ op: 'get', paths: ['publicConfig/booking'] })).status, 200);
  assert.equal((await db({ op: 'get', paths: ['settings/general'] })).status, 401);
  const rate = { type: 'update', path: 'ticketRatings/abcdef0123456789', data: { rated: true, ratings: { a: 5 }, ratedAt: { __op: 'serverTimestamp' } } };
  assert.equal((await db({ op: 'commit', writes: [{ ...rate, data: { ...rate.data, ticketId: 'evil' } }] })).status, 403);
  assert.equal((await db({ op: 'commit', writes: [rate] })).status, 200);
  assert.equal((await db({ op: 'commit', writes: [rate] })).status, 403);
  assert.equal((await db({ op: 'commit', writes: [set('serviceRequests/r1', { name: 'Ali' })] })).status, 200);
  assert.equal((await db({ op: 'commit', writes: [set('serviceRequests/r1', { name: 'overwrite' })] })).status, 403);
  assert.equal((await db({ op: 'commit', writes: [set('inventory/x', { name: 'hack' })] })).status, 401);
});

await test('daily backup + restore deleted docs + server audit log', async () => {
  const r = await runDailyJobs(env);
  assert.ok(r.backup.docs > 5, JSON.stringify(r));
  const list = (await fn('listSnapshots', {}, admin)).body.data.snapshots;
  assert.equal(list.length, 1);
  assert.equal((await fn('listSnapshots', {}, cash)).status, 403);
  await db({ op: 'commit', writes: [{ type: 'delete', path: 'inventory/i1' }] }, admin);
  const day = list[0].day;
  const file = (await fn('snapshotFile', { day, coll: 'inventory' }, admin)).body.data.docs;
  assert.ok(file.some((d) => d.__id === 'i1' && d.name === 'Pump'));
  const rs = await fn('restoreSnapshot', { day, collections: ['inventory'], mode: 'missing' }, admin);
  assert.equal(rs.body.data.restored.inventory, 1);
  const back = await db({ op: 'get', paths: ['inventory/i1'] }, admin);
  assert.equal(back.body.docs[0].d.name, 'Pump');
  const log = (await fn('auditLog', { limit: 5 }, admin)).body.data.entries;
  assert.ok(log.length && log[0].name === 'Admin');
});

await test('server reports: branches P&L, dead stock, commissions, warranty, daily, search', async () => {
  const now = { __op: 'serverTimestamp' };
  const old = '@ts:2025-01-01T10:00:00.000000000Z';
  const W = [
    set('inventory/p1', { name: 'مضخة مياه', serialNumber: 'SN-100', quantity: 3, cost: 100, price: 150, isDeleted: false, warehouseId: 'main', category: 'مضخات' }),
    set('inventory/p2', { name: 'Old Valve', serialNumber: 'SN-200', quantity: 4, cost: 50, price: 80, isDeleted: false, warehouseId: 'b2' }),
    set('transactions/s1', { type: 'sell', timestamp: now, finalTotal: 300, warehouseId: 'main', operator: 'Ali', invoiceNumber: 'INV-1', customerName: 'Mona', items: [{ id: 'p1', name: 'مضخة مياه', serialNumber: 'DEV-777', quantity: 2, price: 150, cost: 100, warrantyEndDate: '2099-01-01' }] }),
    set('transactions/s2', { type: 'sell', timestamp: old, finalTotal: 80, warehouseId: 'b2', items: [{ id: 'p2', quantity: 1, price: 80, cost: 50 }] }),
    set('expenses/e1', { amount: 40, date: now, warehouseId: 'main' }),
    set('tickets/t9', { assignedTechnician: 'Karim', status: 'delivered_to_customer', totalCost: 500, totalPaid: 500, deliveredAt: new Date().toISOString(), createdAt: now }),
  ];
  assert.equal((await db({ op: 'commit', writes: W }, admin)).status, 200);
  const br = (await fn('branchReport', {}, admin)).body.data.rows;
  const main = br.find((r) => r.warehouseId === 'main');
  assert.equal(main.revenue, 300); assert.equal(main.cost, 200); assert.equal(main.expenses, 40); assert.equal(main.net, 60);
  assert.equal((await fn('branchReport', {}, cash)).status, 403);
  const dead = (await fn('deadStock', { days: 90 }, admin)).body.data.rows;
  assert.ok(dead.some((r) => r.id === 'p2')); assert.ok(!dead.some((r) => r.id === 'p1'));
  const com = (await fn('commissions', {}, admin)).body.data.rows;
  assert.equal(com[0].tech, 'Karim'); assert.equal(com[0].total, 500);
  const w = (await fn('warrantyLookup', { serial: 'dev-777' }, cash)).body.data.rows;
  assert.equal(w[0].inWarranty, true); assert.equal(w[0].seller, 'Ali');
  const d = (await fn('dailyStats', {}, admin)).body.data;
  assert.equal(d.invoices, 1); assert.equal(d.sales, 300);
  const sr = await db({ op: 'search', s: { coll: 'inventory', text: 'مضخه' } }, cash);
  assert.equal(sr.body.docs.length, 1); assert.equal(sr.body.docs[0].p, 'inventory/p1');
  assert.equal((await db({ op: 'search', s: { coll: 'inventory', text: 'SN-2' } }, cash)).body.docs[0].p, 'inventory/p2');
  assert.equal((await db({ op: 'search', s: { coll: 'inventory', text: 'valve', warehouseId: 'main' } }, cash)).body.docs.length, 0);
});

await test('manager discount approval', async () => {
  await db({ op: 'commit', writes: [{ type: 'update', path: 'employees/mgr', data: { 'limits.maxDiscountPercent': 10 } }] }, admin);
  assert.equal((await fn('approveDiscount', { email: 'hr@x.com', password: 'hr1234', pct: 20 }, cash)).status, 403);
  assert.equal((await fn('approveDiscount', { email: 'hr@x.com', password: 'hr1234', pct: 8 }, cash)).body.data.ok, true);
  assert.equal((await fn('approveDiscount', { email: 'hr@x.com', password: 'nope', pct: 8 }, cash)).status, 401);
  assert.equal((await db({ op: 'commit', writes: [{ type: 'update', path: 'employees/cash', data: { 'limits.maxDiscountPercent': 90 } }] }, cash)).status, 403);
});

await test('Cairo day boundaries (winter/summer)', async () => {
  assert.equal(new Date(cairoDayStartMs('2026-12-03')).toISOString(), '2026-12-02T22:00:00.000Z');
  assert.equal(new Date(cairoDayStartMs('2026-07-15')).toISOString(), '2026-07-14T21:00:00.000Z');
});

console.log(`\n${passed} passed${process.exitCode ? ' — FAILURES' : ''}`);
process.exit(process.exitCode || 0);
