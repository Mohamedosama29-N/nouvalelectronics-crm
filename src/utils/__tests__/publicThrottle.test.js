import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { handleDbRequest } from '../../../server/handler.js';

// صفحة الحجز أونلاين (من غير دخول): 5 طلبات لكل جهاز في الساعة
describe('public booking throttle', () => {
  it('6th request from the same IP is refused', async () => {
    const env = { TURSO_DATABASE_URL: `file:${path.join(os.tmpdir(), `thr-${Date.now()}.db`)}` };
    const req = (i) => handleDbRequest({ op: 'commit', writes: [{ path: `serviceRequests/r${i}`, type: 'set', data: { name: 'x', phone: '0100' } }] }, '', env, { ip: '1.2.3.4' });
    const codes = [];
    for (let i = 0; i < 6; i += 1) codes.push((await req(i)).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes[5]).toBe(429);
  });
});
