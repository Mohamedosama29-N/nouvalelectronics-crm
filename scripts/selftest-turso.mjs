// 🧪 تجربة شاملة لطبقة Turso على SQLite محلي (من غير نت): node scripts/selftest-turso.mjs
// بتشغّل نفس كود السيرفر ونفس بديل firebase/firestore اللي التطبيق بيستخدمه.
import assert from 'node:assert/strict';
import { handleDbRequest } from '../server/handler.js';
import { importDocs, countByParent } from '../server/dbCore.js';
import { createLocalClient } from '../server/sqliteLocal.js';
import { encodeValue } from '../src/firebase/turso/wire.js';
import * as F from '../src/firebase/turso/firestore.js';

const env = { TURSO_DATABASE_URL: 'file::memory:', TURSO_API_AUTH: 'off' };
let calls = 0;
F.__setTransport({
  apiUrl: '/api/db',
  token: async () => null,
  fetch: async (_url, init) => {
    calls += 1;
    if (globalThis.__offline) throw new TypeError('Failed to fetch');
    const out = await handleDbRequest(JSON.parse(init.body), null, env);
    return { ok: out.status === 200, status: out.status, text: async () => out.body };
  },
});

const { collection, doc, query, where, orderBy, limit, startAfter, getDocs, getDoc, setDoc, addDoc, updateDoc, deleteDoc,
  writeBatch, runTransaction, serverTimestamp, increment, arrayUnion, arrayRemove, deleteField, Timestamp, onSnapshot,
  getCountFromServer, getAggregateFromServer, sum, count, documentId, limitToLast, GeoPoint } = F;
const db = F.getFirestore();
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed += 1; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n', e); process.exitCode = 1; } };

console.log('Turso layer self-test');

await test('set/get with all types', async () => {
  const t = Timestamp.fromDate(new Date('2026-01-02T03:04:05.678Z'));
  await setDoc(doc(db, 'inventory', 'a1'), { name: 'Pump', qty: 5, price: 10.5, isDeleted: false, tags: ['x', 'y'], at: t, when: new Date('2026-02-01T00:00:00Z'), handle: '@shop', nested: { deep: { v: 1 } }, nil: null, gp: new GeoPoint(30, 31), ref: doc(db, 'warehouses', 'main'), skip: undefined });
  const s = await getDoc(doc(db, 'inventory', 'a1'));
  assert.equal(s.exists(), true);
  const d = s.data();
  assert.equal(d.name, 'Pump'); assert.equal(d.qty, 5); assert.equal(d.price, 10.5); assert.equal(d.isDeleted, false);
  assert.ok(d.at instanceof Timestamp); assert.equal(d.at.toMillis(), t.toMillis());
  assert.ok(d.when instanceof Timestamp); assert.equal(d.handle, '@shop'); assert.equal(d.nested.deep.v, 1);
  assert.equal(d.nil, null); assert.ok(d.gp instanceof GeoPoint); assert.equal(d.ref.path, 'warehouses/main'); assert.equal('skip' in d, false);
  assert.equal(s.get('nested.deep.v'), 1);
  assert.equal((await getDoc(doc(db, 'inventory', 'nope'))).exists(), false);
});

await test('addDoc + serverTimestamp + update with sentinels', async () => {
  const ref = await addDoc(collection(db, 'inventory'), { name: 'Valve', qty: 1, tags: ['a'], createdAt: serverTimestamp(), isDeleted: false, extra: 1 });
  assert.equal(ref.id.length, 20);
  await updateDoc(ref, { qty: increment(4), tags: arrayUnion('b', 'a'), extra: deleteField(), 'meta.by': 'ali' });
  await updateDoc(ref, 'tags', arrayRemove('a'));
  const d = (await getDoc(ref)).data();
  assert.equal(d.qty, 5); assert.deepEqual(d.tags, ['b']); assert.equal('extra' in d, false); assert.equal(d.meta.by, 'ali');
  assert.ok(d.createdAt instanceof Timestamp); assert.ok(Math.abs(d.createdAt.toMillis() - Date.now()) < 5000);
});

await test('update on missing doc → not-found', async () => {
  await assert.rejects(updateDoc(doc(db, 'inventory', 'ghost'), { a: 1 }), (e) => e.code === 'not-found');
});

await test('set merge keeps other fields', async () => {
  await setDoc(doc(db, 'settings', 'system'), { a: 1, nested: { x: 1, y: 2 } });
  await setDoc(doc(db, 'settings', 'system'), { b: 2, nested: { y: 3 } }, { merge: true });
  const d = (await getDoc(doc(db, 'settings', 'system'))).data();
  assert.deepEqual(d, { a: 1, b: 2, nested: { x: 1, y: 3 } });
});

await test('queries: ==, bool, in, array-contains(-any), ranges, order, limit, cursor, count, sum', async () => {
  const b = writeBatch(db);
  for (let i = 0; i < 30; i += 1) {
    b.set(doc(db, 'tickets', `t${String(i).padStart(2, '0')}`), {
      n: i, status: i % 3 === 0 ? 'open' : 'closed', isDeleted: i === 7, warehouseId: i % 2 ? 'w1' : 'w2',
      searchTokens: [`k${i % 5}`, 'all'], createdAt: Timestamp.fromMillis(1_700_000_000_000 + i * 1000), amount: i * 2,
      ...(i === 29 ? {} : { name: `name-${String(29 - i).padStart(2, '0')}` }),
    });
  }
  await b.commit();
  const T = collection(db, 'tickets');
  const ids = (s) => s.docs.map((d) => d.id);
  assert.equal((await getDocs(query(T, where('status', '==', 'open')))).size, 10);
  assert.equal((await getDocs(query(T, where('isDeleted', '==', false)))).size, 29);
  assert.equal((await getDocs(query(T, where('isDeleted', '==', true)))).size, 1);
  assert.equal((await getDocs(query(T, where('n', '==', 0)))).size, 1); // 0 مش false
  assert.equal((await getDocs(query(T, where('status', 'in', ['open', 'x'])))).size, 10);
  assert.equal((await getDocs(query(T, where('status', 'not-in', ['open'])))).size, 20);
  assert.equal((await getDocs(query(T, where('status', '!=', 'open')))).size, 20);
  assert.equal((await getDocs(query(T, where('searchTokens', 'array-contains', 'k1')))).size, 6);
  assert.equal((await getDocs(query(T, where('searchTokens', 'array-contains-any', ['k1', 'k2'])))).size, 12);
  const from = Timestamp.fromMillis(1_700_000_000_000 + 20_000);
  assert.equal((await getDocs(query(T, where('createdAt', '>=', from)))).size, 10);
  assert.equal((await getDocs(query(T, where('createdAt', '<', from)))).size, 20);
  assert.equal((await getDocs(query(T, where('createdAt', '>=', new Date(1_700_000_000_000 + 25_000))))).size, 5);
  assert.equal((await getDocs(query(T, where('n', '>', 25)))).size, 4);
  const desc = await getDocs(query(T, orderBy('createdAt', 'desc'), limit(3)));
  assert.deepEqual(ids(desc), ['t29', 't28', 't27']);
  const p2 = await getDocs(query(T, orderBy('createdAt', 'desc'), startAfter(desc.docs[2]), limit(3)));
  assert.deepEqual(ids(p2), ['t26', 't25', 't24']);
  const byName = await getDocs(query(T, orderBy('name')));
  assert.equal(byName.size, 29, 'orderBy excludes docs missing the field');
  assert.equal(byName.docs[0].id, 't28');
  const last = await getDocs(query(T, orderBy('n'), limitToLast(2)));
  assert.deepEqual(ids(last), ['t28', 't29']);
  const multi = await getDocs(query(T, where('warehouseId', '==', 'w1'), where('isDeleted', '==', false), orderBy('n', 'desc'), limit(2)));
  assert.deepEqual(ids(multi), ['t29', 't27'].filter(Boolean).length === 2 ? ['t29', 't27'] : []);
  const byId = await getDocs(query(T, orderBy(documentId()), startAfter('t27')));
  assert.deepEqual(ids(byId), ['t28', 't29']);
  assert.equal((await getDocs(query(T, where(documentId(), 'in', ['t01', 't02'])))).size, 2);
  assert.equal((await getCountFromServer(query(T, where('status', '==', 'open')))).data().count, 10);
  assert.equal((await getCountFromServer(query(T, limit(5)))).data().count, 5);
  const agg = (await getAggregateFromServer(query(T, where('warehouseId', '==', 'w2')), { total: sum('amount'), c: count() })).data();
  assert.equal(agg.c, 15); assert.equal(agg.total, [...Array(15)].reduce((a, _, k) => a + k * 2 * 2, 0));
});

await test('transaction: increment counter concurrently without losing updates', async () => {
  const ref = doc(db, 'counters', 'invoice');
  await setDoc(ref, { n: 0 });
  await Promise.all([...Array(8)].map(() => runTransaction(db, async (tx) => {
    const s = await tx.get(ref);
    tx.update(ref, { n: s.data().n + 1 });
  })));
  assert.equal((await getDoc(ref)).data().n, 8);
});

await test('onSnapshot: initial + own write is pushed immediately with docChanges', async () => {
  const events = [];
  const unsub = onSnapshot(query(collection(db, 'kitchenOrders'), where('status', '==', 'new')), (s) => events.push(s.docChanges().map((c) => `${c.type}:${c.doc.id}`)));
  await new Promise((r) => setTimeout(r, 50));
  await setDoc(doc(db, 'kitchenOrders', 'o1'), { status: 'new' });
  await new Promise((r) => setTimeout(r, 50));
  await updateDoc(doc(db, 'kitchenOrders', 'o1'), { status: 'done' });
  await new Promise((r) => setTimeout(r, 50));
  unsub();
  assert.deepEqual(events, [[], ['added:o1'], ['removed:o1']]);
  let docEvents = 0;
  const u2 = onSnapshot(doc(db, 'kitchenOrders', 'o1'), (s) => { docEvents += 1; assert.equal(s.exists(), true); });
  await new Promise((r) => setTimeout(r, 50)); u2();
  assert.equal(docEvents, 1);
});

await test('offline: reads come from cache, writes queue and flush once online (no double apply)', async () => {
  const ref = doc(db, 'inventory', 'a1');
  await getDoc(ref);
  globalThis.__offline = true;
  const s = await getDoc(ref);
  assert.equal(s.metadata.fromCache, true); assert.equal(s.data().name, 'Pump');
  // localStorage مش موجود في Node، فبنعمل واحد بسيط
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const p = updateDoc(ref, { qty: increment(1) });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(F.pendingWritesCount(), 1);
  globalThis.__offline = false;
  await F.waitForPendingWrites();
  await p;
  assert.equal(F.pendingWritesCount(), 0);
  assert.equal((await getDoc(ref)).data().qty, 6);
});

await test('idempotent commit id: same commit sent twice applies once', async () => {
  const body = { op: 'commit', id: 'fixed-1', writes: [{ type: 'update', path: 'inventory/a1', data: { qty: { __op: { kind: 'increment', n: 10 } } } }] };
  await handleDbRequest(body, null, env); await handleDbRequest(body, null, env);
  assert.equal((await getDoc(doc(db, 'inventory', 'a1'))).data().qty, 16);
});

await test('delete + tombstone + changes feed', async () => {
  const before = JSON.parse((await handleDbRequest({ op: 'changes', since: -1 }, null, env)).body).seq;
  await deleteDoc(doc(db, 'inventory', 'a1'));
  const ch = JSON.parse((await handleDbRequest({ op: 'changes', since: before }, null, env)).body);
  assert.deepEqual(ch.parents, ['inventory']);
  assert.equal((await getDoc(doc(db, 'inventory', 'a1'))).exists(), false);
});

await test('large result is paged transparently (>5000 docs)', async () => {
  for (let k = 0; k < 6; k += 1) {
    const b = writeBatch(db);
    for (let i = 0; i < 1000; i += 1) b.set(doc(db, 'bulk', `b${k}-${i}`), { k, i });
    await b.commit();
  }
  const s = await getDocs(collection(db, 'bulk'));
  assert.equal(s.size, 6000);
  assert.equal(new Set(s.docs.map((d) => d.id)).size, 6000);
  assert.equal((await getDocs(query(collection(db, 'bulk'), limit(5500)))).size, 5500);
});

await test('delete-all loop (same as deleteAllDocs in utils/fullBackup.js) empties a 1000-doc collection', async () => {
  const b = writeBatch(db); for (let i = 0; i < 1000; i += 1) b.set(doc(db, 'wipeme', `w${i}`), { i, isDeleted: i % 10 === 0 }); await b.commit();
  let deleted = 0;
  for (;;) {
    const s = await getDocs(query(collection(db, 'wipeme'), orderBy('__name__'), limit(400)));
    if (s.empty) break;
    const wb = writeBatch(db); s.docs.forEach((d) => wb.delete(d.ref)); await wb.commit(); deleted += s.size;
  }
  assert.equal(deleted, 1000);
  assert.equal((await getCountFromServer(collection(db, 'wipeme'))).data().count, 0);
});

await test('auth required when not disabled', async () => {
  const r = await handleDbRequest({ op: 'ping' }, null, { ...env, TURSO_API_AUTH: '', FIREBASE_PROJECT_ID: 'p' });
  assert.equal(r.status, 401);
});

await test('migration import: never overwrites app-edited or app-deleted docs; re-run is safe', async () => {
  const c = createLocalClient(':memory:');
  const { ensureSchema, commit } = await import('../server/dbCore.js');
  await ensureSchema(c);
  const docs = [
    { path: 'customers/c1', data: encodeValue({ name: 'A', at: Timestamp.fromMillis(1e12) }) },
    { path: 'customers/c2', data: encodeValue({ name: 'B' }) },
    { path: 'customers/c3', data: encodeValue({ name: 'C' }) },
  ];
  await importDocs(c, docs);
  await commit(c, { writes: [{ type: 'update', path: 'customers/c1', data: { name: 'A-edited' } }, { type: 'delete', path: 'customers/c3' }] });
  await importDocs(c, [...docs, { path: 'customers/c2', data: encodeValue({ name: 'B2' }) }]);
  const { rows } = await c.execute('SELECT path, data FROM docs ORDER BY path');
  assert.deepEqual(rows.map((r) => [r.path, JSON.parse(r.data).name]), [['customers/c1', 'A-edited'], ['customers/c2', 'B2']]);
  assert.deepEqual(await countByParent(c), { customers: 2 });
});

console.log(`\n${passed} passed, ${calls} API calls${process.exitCode ? ' — FAILURES' : ''}`);
process.exit(process.exitCode || 0);
