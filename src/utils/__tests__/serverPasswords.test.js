import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { hashPassword, verifyPassword, isStrongHash } from '../../../server/session.js';
import { createLocalClient } from '../../../server/sqliteLocal.js';
import { commit, ensureSchema, importDocs, readDoc } from '../../../server/dbCore.js';
import { upgradeStoredPasswords } from '../../../server/cron.js';

const legacy = (p) => createHash('sha256').update(`nouval-erp-pw-v1::${p}`).digest('hex');

describe('password hashing', () => {
  it('new hashes are scrypt with a per-user salt', () => {
    const a = hashPassword('secret1'); const b = hashPassword('secret1');
    expect(isStrongHash(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(verifyPassword('secret1', a)).toEqual({ valid: true, upgraded: false });
    expect(verifyPassword('nope', a).valid).toBe(false);
  });
  it('legacy SHA hashes still log in and ask for an upgrade', () => {
    expect(verifyPassword('secret1', legacy('secret1'))).toEqual({ valid: true, upgraded: true });
  });
  it('a SHA hash written by the browser is wrapped with scrypt and still verifies', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'employees/e1', data: { name: 'x', pass: legacy('old') } }]);
    await commit(c, { writes: [{ type: 'update', path: 'employees/e1', data: { pass: legacy('new1') } }] });
    const stored = (await readDoc(c, 'employees/e1')).pass;
    expect(isStrongHash(stored)).toBe(true);
    expect(verifyPassword('new1', stored).valid).toBe(true);
  });
  it('the daily job upgrades hashes at rest', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'employees/e2', data: { name: 'y', pass: legacy('abc123') } }]);
    expect(await upgradeStoredPasswords(c)).toEqual({ upgraded: 1 });
    expect(verifyPassword('abc123', (await readDoc(c, 'employees/e2')).pass).valid).toBe(true);
  });
});

import { runBackup, copySnapshotOffsite } from '../../../server/backup.js';
describe('offsite backup', () => {
  it('copies the day snapshot into the second database', async () => {
    const c = createLocalClient(); await ensureSchema(c);
    await importDocs(c, [{ path: 'customers/a', data: { name: 'a' } }]);
    const b = await runBackup(c);
    const dst = createLocalClient();
    const r = await copySnapshotOffsite(c, b.day, { BACKUP_TURSO_URL: 'x', BACKUP_TURSO_TOKEN: 'y' }, () => dst);
    expect(r.parts).toBeGreaterThan(0);
    const { rows } = await dst.execute('SELECT COUNT(*) AS n FROM snapshots');
    expect(Number(rows[0].n)).toBe(r.parts);
  });
});
