// ⚡ تعديلات من «مستخدم تاني» بتوصل بطلب sync واحد، والنتيجة = التحميل الكامل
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
const other = (writes) => handleDbRequest({ op: 'commit', writes }, '', env); // مستخدم تاني (مش من نفس الجهاز)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 6; i += 1) await sleep(15); };
let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe('turso sync polling', () => {
  it('other users’ changes arrive in one sync request and match a full refetch', async () => {
    const db = {};
    const coll = F.collection(db, 'syncT');
    const ids = [];
    for (let i = 0; i < 30; i += 1) { const id = `d${i}`; ids.push(id); await other([{ type: 'set', path: `syncT/${id}`, data: { n: Math.floor(rnd() * 40), s: rnd() < 0.5 ? 'a' : 'b' } }]); }
    const queries = [F.query(coll, F.where('s', '==', 'a'), F.orderBy('n')), F.query(coll, F.orderBy('n', 'desc'), F.limit(6)), F.query(coll)];
    const latest = queries.map(() => null);
    const unsubs = queries.map((q, i) => F.onSnapshot(q, (s) => { latest[i] = s.docs.map((d) => d.id); }));
    await settle();
    await F.__pollNow(); // أول دورة بتسجّل رقم البداية
    let next = 30;
    for (let step = 0; step < 40; step += 1) {
      const r = rnd();
      if (r < 0.3) { const id = `d${next++}`; ids.push(id); await other([{ type: 'set', path: `syncT/${id}`, data: { n: Math.floor(rnd() * 40), s: rnd() < 0.5 ? 'a' : 'b' } }]); }
      else if (r < 0.8) await other([{ type: 'update', path: `syncT/${ids[Math.floor(rnd() * ids.length)]}`, data: rnd() < 0.5 ? { n: Math.floor(rnd() * 40) } : { s: rnd() < 0.5 ? 'a' : 'b' } }]);
      else { const k = Math.floor(rnd() * ids.length); await other([{ type: 'delete', path: `syncT/${ids[k]}` }]); ids.splice(k, 1); }
      calls = [];
      await F.__pollNow();
      await settle();
      for (let i = 0; i < queries.length; i += 1) {
        const full = (await F.getDocs(queries[i])).docs.map((d) => d.id);
        expect({ step, i, ids: latest[i] }).toEqual({ step, i, ids: full });
      }
    }
    // تعديل بسيط من مستخدم تاني → طلب sync واحد بس (من غير طلب query منفصل لكل شاشة) في أغلب الحالات
    await other([{ type: 'update', path: `syncT/${ids[0]}`, data: { s: 'zzz' } }]);
    calls = [];
    await F.__pollNow(); await settle();
    expect(calls.filter((c) => c.op === 'sync').length).toBe(1);
    expect(calls.filter((c) => c.op === 'query').length).toBeLessThanOrEqual(1);
    unsubs.forEach((u) => u());
  }, 60000);
});
