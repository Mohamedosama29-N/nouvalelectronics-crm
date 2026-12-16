import { describe, expect, it } from 'vitest';
import { createTursoClient } from '../../../server/turso.js';

const okRes = (rows = []) => ({ cols: rows.length ? Object.keys(rows[0]).map((name) => ({ name })) : [], rows: rows.map((r) => Object.values(r).map((v) => ({ type: typeof v === 'number' ? 'integer' : 'text', value: String(v) }))), affected_row_count: 1 });

describe('turso atomic (Hrana batch)', () => {
  it('sends BEGIN/stmts/COMMIT/ROLLBACK with chained conditions in one request', async () => {
    let sent;
    const c = createTursoClient({ url: 'libsql://x.turso.io', authToken: 't', fetchImpl: async (_u, init) => {
      sent = JSON.parse(init.body);
      return { ok: true, json: async () => ({ results: [{ type: 'ok', response: { type: 'batch', result: { step_results: [okRes(), okRes(), okRes([{ seq: 7 }]), okRes(), null], step_errors: [null, null, null, null, null] } } }, { type: 'ok', response: { type: 'close' } }] }) };
    } });
    const r = await c.atomic(['UPDATE a SET b = 1', { sql: 'SELECT ? AS seq', args: [7] }]);
    const steps = sent.requests[0].batch.steps;
    expect(steps.map((s) => s.stmt.sql)).toEqual(['BEGIN IMMEDIATE', 'UPDATE a SET b = 1', 'SELECT ? AS seq', 'COMMIT', 'ROLLBACK']);
    expect(steps[1].condition).toEqual({ type: 'ok', step: 0 });
    expect(steps[4].condition).toEqual({ type: 'not', cond: { type: 'ok', step: 3 } });
    expect(r[1].rows[0].seq).toBe(7);
  });
  it('reports which statement failed', async () => {
    const c = createTursoClient({ url: 'libsql://x.turso.io', authToken: 't', fetchImpl: async () => ({ ok: true, json: async () => ({ results: [{ type: 'ok', response: { type: 'batch', result: { step_results: [okRes(), null, null, null, okRes()], step_errors: [null, { message: 'malformed JSON' }, null, null, null] } } }] }) }) });
    await expect(c.atomic(['SELECT 1', 'SELECT 2'])).rejects.toMatchObject({ step: 0 });
  });
});
