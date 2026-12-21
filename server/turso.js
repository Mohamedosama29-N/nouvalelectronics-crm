// 🌐 عميل Turso خفيف بالـ HTTP (Hrana over HTTP v2) — من غير أي مكتبة، بس fetch.
// docs: https://docs.turso.tech/sdk/http/reference
//
// الواجهة (نفسها في sqliteLocal.js عشان التجارب):
//   execute(sql, args)  → { rows: [{col: value}], rowsAffected }
//   batch([{sql,args}]) → [result]   (بالترتيب، من غير transaction)
//   transaction()       → tx { execute, batch, commit, rollback }   (BEGIN IMMEDIATE)

const enc = (v) => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (typeof v === 'bigint') return { type: 'integer', value: v.toString() };
  if (typeof v === 'number') return Number.isInteger(v) && Number.isSafeInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  return { type: 'text', value: String(v) };
};
const dec = (c) => {
  if (!c || c.type === 'null') return null;
  if (c.type === 'integer') { const n = Number(c.value); return Number.isSafeInteger(n) ? n : c.value; }
  if (c.type === 'float') return Number(c.value);
  if (c.type === 'blob') return c.base64;
  return c.value;
};

export class TursoError extends Error {
  constructor(message, code) { super(message); this.name = 'TursoError'; this.code = code || 'internal'; /** @type {number | undefined} رقم الخطوة اللي فشلت في الـ batch */ this.step = undefined; }
}
export const isBusy = (e) => /SQLITE_BUSY|database is locked|busy/i.test(String(e?.message || e));

function toResult(r) {
  if (!r) throw new TursoError('empty result');
  if (r.type === 'error') throw new TursoError(r.error?.message || 'SQL error', 'sql');
  const res = r.response?.result;
  if (!res) return { rows: [], rowsAffected: 0 };
  const cols = (res.cols || []).map((c) => c.name);
  const rows = (res.rows || []).map((row) => { const o = {}; cols.forEach((n, i) => { o[n] = dec(row[i]); }); return o; });
  return { rows, rowsAffected: res.affected_row_count || 0 };
}

const stmt = (s) => (typeof s === 'string' ? { sql: s, args: [] } : s);

export function createTursoClient({ url, authToken, fetchImpl = globalThis.fetch }) {
  if (!url) throw new TursoError('TURSO_DATABASE_URL مش مضبوط', 'failed-precondition');
  const base = url.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');

  async function pipeline(requests, baton = null, baseUrl = base) {
    let res;
    try {
      res = await fetchImpl(`${baseUrl}/v2/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ baton, requests }),
      });
    } catch (e) { throw new TursoError(`تعذر الاتصال بـ Turso: ${e.message}`, 'unavailable'); }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new TursoError(`Turso HTTP ${res.status}: ${t.slice(0, 300)}`, res.status === 401 || res.status === 403 ? 'permission-denied' : 'unavailable');
    }
    return res.json();
  }
  const execReq = (s) => { const x = stmt(s); return { type: 'execute', stmt: { sql: x.sql, args: (x.args || []).map(enc) } }; };

  async function execute(sql, args = []) {
    const out = await pipeline([execReq({ sql, args }), { type: 'close' }]);
    return toResult(out.results[0]);
  }
  async function batch(stmts) {
    if (!stmts.length) return [];
    const out = await pipeline([...stmts.map(execReq), { type: 'close' }]);
    return stmts.map((_, i) => toResult(out.results[i]));
  }
  async function transaction() {
    const first = await pipeline([execReq('BEGIN IMMEDIATE')]);
    toResult(first.results[0]);
    let baton = first.baton; let baseUrl = first.base_url || base; let closed = false;
    const send = async (reqs) => {
      if (closed) throw new TursoError('transaction closed');
      const out = await pipeline(reqs, baton, baseUrl);
      baton = out.baton; if (out.base_url) baseUrl = out.base_url;
      return out;
    };
    return {
      async execute(sql, args = []) { const out = await send([execReq({ sql, args })]); return toResult(out.results[0]); },
      async batch(stmts) {
        if (!stmts.length) return [];
        const out = await send(stmts.map(execReq));
        return stmts.map((_, i) => toResult(out.results[i])); // أي خطأ بيرمي، والمتصل بيعمل rollback
      },
      async commit() { const out = await send([execReq('COMMIT'), { type: 'close' }]); closed = true; toResult(out.results[0]); },
      async rollback() { if (closed) return; try { await send([execReq('ROLLBACK'), { type: 'close' }]); } catch { /* الاتصال اتقفل أصلاً */ } closed = true; },
    };
  }
  /**
   * ⚡ transaction كاملة في طلب HTTP واحد (Hrana batch بشروط): BEGIN → الجمل → COMMIT، ولو أي جملة
   * فشلت الباقي بيتساب وبيحصل ROLLBACK. القفل بيتمسك جوه Turso لمدة تنفيذ الجمل بس (ملّي ثواني)،
   * بدل ما يفضل ماسك طول رحلات الشبكة بين السيرفر وTurso (اللي كانت بتخلّي المستخدمين يستنوا بعض).
   */
  async function atomic(stmts) {
    const n = stmts.length;
    const steps = [{ stmt: execReq('BEGIN IMMEDIATE').stmt }];
    stmts.forEach((st, i) => steps.push({ stmt: execReq(st).stmt, condition: { type: 'ok', step: i } }));
    steps.push({ stmt: execReq('COMMIT').stmt, condition: { type: 'ok', step: n } });
    steps.push({ stmt: execReq('ROLLBACK').stmt, condition: { type: 'not', cond: { type: 'ok', step: n + 1 } } });
    const out = await pipeline([{ type: 'batch', batch: { steps } }, { type: 'close' }]);
    const r = out.results?.[0];
    if (!r || r.type === 'error') throw new TursoError(r?.error?.message || 'batch error', 'sql');
    const res = r.response?.result || {};
    const errs = res.step_errors || []; const results = res.step_results || [];
    const bad = errs.findIndex((e) => e);
    if (bad !== -1) { const e = new TursoError(errs[bad]?.message || 'SQL error', 'sql'); e.step = bad - 1; throw e; }
    if (!results[n + 1]) throw new TursoError('COMMIT اتساب', 'aborted');
    return stmts.map((_, i) => toResult({ type: 'ok', response: { result: results[i + 1] } }));
  }
  return { execute, batch, transaction, atomic, kind: 'turso' };
}
