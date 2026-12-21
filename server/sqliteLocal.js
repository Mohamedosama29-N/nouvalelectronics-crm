// 🧪 نفس واجهة server/turso.js بس على ملف SQLite محلي (node:sqlite — Node 22.5+).
// بيستخدم في التجارب، وفي التشغيل المحلي لو TURSO_DATABASE_URL=file:local.db
import { DatabaseSync } from 'node:sqlite';

export function createLocalClient(file = ':memory:') {
  const db = new DatabaseSync(file);
  const run = (sql, args = []) => {
    const st = db.prepare(sql);
    const a = args.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === undefined ? null : v));
    if (/^\s*(select|with|pragma|explain)/i.test(sql) || /\breturning\b/i.test(sql)) return { rows: st.all(...a).map((r) => ({ ...r })), rowsAffected: 0 };
    const r = st.run(...a);
    return { rows: [], rowsAffected: Number(r.changes || 0) };
  };
  const norm = (s) => (typeof s === 'string' ? { sql: s, args: [] } : s);
  let locked = Promise.resolve();
  return {
    kind: 'local',
    async execute(sql, args) { return run(sql, args); },
    async batch(stmts) { return stmts.map((s) => { const x = norm(s); return run(x.sql, x.args); }); },
    async transaction() {
      // تسلسل الـ transactions جوه نفس العملية (زي القفل في Turso)
      let release; const prev = locked; locked = new Promise((r) => { release = r; }); await prev;
      db.exec('BEGIN IMMEDIATE'); let open = true;
      return {
        async execute(sql, args) { return run(sql, args); },
        async batch(stmts) { return stmts.map((s) => { const x = norm(s); return run(x.sql, x.args); }); },
        async commit() { if (open) { db.exec('COMMIT'); open = false; release(); } },
        async rollback() { if (open) { try { db.exec('ROLLBACK'); } catch { /* */ } open = false; release(); } },
      };
    },
    /** ⚡ كل الجمل في transaction واحدة (نفس atomic في turso.js). الخطأ بيرجع معاه رقم الجملة (step) */
    async atomic(stmts) {
      /** @type {() => void} */
      let release = () => {}; const prev = locked; locked = new Promise((r) => { release = r; }); await prev;
      try {
        db.exec('BEGIN IMMEDIATE');
        const out = [];
        for (let i = 0; i < stmts.length; i += 1) {
          const x = norm(stmts[i]);
          try { out.push(run(x.sql, x.args)); } catch (e) {
            try { db.exec('ROLLBACK'); } catch { /* */ }
            const err = /** @type {Error & { step?: number }} */ (new Error(e.message)); err.step = i; throw err;
          }
        }
        db.exec('COMMIT');
        return out;
      } finally { release(); }
    },
    close() { db.close(); },
  };
}
