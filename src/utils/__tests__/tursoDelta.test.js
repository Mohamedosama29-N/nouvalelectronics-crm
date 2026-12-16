// ⚡ التحديث الجزئي للاستعلامات المفتوحة لازم يطلع نفس نتيجة التحميل الكامل بالظبط
import { describe, expect, it } from 'vitest';
import { handleDbRequest } from '../../../server/handler.js';
import * as F from '../../firebase/turso/firestore.js';

const env = { TURSO_DATABASE_URL: 'file::memory:', TURSO_API_AUTH: 'off' };
let calls = [];
F.__setTransport({
  apiUrl: '/api/db',
  token: async () => null,
  fetch: async (_u, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const out = await handleDbRequest(body, '', env);
    return { ok: out.status === 200, status: out.status, text: async () => out.body };
  },
});
const db = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 6; i += 1) await sleep(15); };

// مولد عشوائي ثابت
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe('turso live queries: delta refresh = full refetch', () => {
  it('stays identical through random adds/updates/deletes', async () => {
    const coll = F.collection(db, 'deltaTickets');
    const ids = [];
    for (let i = 0; i < 40; i += 1) {
      const ref = await F.addDoc(coll, { n: Math.floor(rnd() * 50), status: rnd() < 0.5 ? 'open' : 'closed', at: F.Timestamp.fromMillis(1e12 + Math.floor(rnd() * 1e6)) });
      ids.push(ref.id);
    }
    const queries = [
      F.query(coll, F.where('status', '==', 'open'), F.orderBy('n', 'desc'), F.limit(8)),
      F.query(coll, F.orderBy('at')),
      F.query(coll, F.where('n', '>=', 20)),
      F.query(coll, F.limit(12)),
      F.query(coll, F.where('status', '==', 'closed')),
    ];
    const latest = queries.map(() => null);
    const unsubs = queries.map((q, i) => F.onSnapshot(q, (s) => { latest[i] = s.docs.map((d) => d.id); }));
    await settle();
    const check = async (step) => {
      for (let i = 0; i < queries.length; i += 1) {
        const full = (await F.getDocs(queries[i])).docs.map((d) => d.id);
        expect({ step, q: i, ids: latest[i] }).toEqual({ step, q: i, ids: full });
      }
    };
    await check('start');
    for (let step = 0; step < 60; step += 1) {
      const r = rnd();
      if (r < 0.3) {
        const ref = await F.addDoc(coll, { n: Math.floor(rnd() * 50), status: rnd() < 0.5 ? 'open' : 'closed', at: F.Timestamp.fromMillis(1e12 + Math.floor(rnd() * 1e6)) });
        ids.push(ref.id);
      } else if (r < 0.8 && ids.length) {
        const id = ids[Math.floor(rnd() * ids.length)];
        await F.updateDoc(F.doc(db, 'deltaTickets', id), rnd() < 0.5 ? { n: Math.floor(rnd() * 50) } : { status: rnd() < 0.5 ? 'open' : 'closed' });
      } else if (ids.length) {
        const k = Math.floor(rnd() * ids.length);
        await F.deleteDoc(F.doc(db, 'deltaTickets', ids[k]));
        ids.splice(k, 1);
      }
      await settle();
      await check(step);
    }
    // التحديثات بعد البداية لازم تكون جزئية (مش تحميل كامل)
    calls = [];
    await F.updateDoc(F.doc(db, 'deltaTickets', ids[0]), { n: 1 });
    await settle();
    const q = calls.filter((c) => c.op === 'query');
    expect(q.length).toBeGreaterThan(0);
    // الاستعلامات اللي مالهاش limit لازم تتحدث جزئي (اللي ليها limit ممكن تحتاج تحميل كامل لو الترتيب اتغير عند الحد)
    expect(q.filter((c) => Number.isInteger(c.q.sinceSeq)).length).toBeGreaterThanOrEqual(3);
    unsubs.forEach((u) => u());
  }, 60000);
});
