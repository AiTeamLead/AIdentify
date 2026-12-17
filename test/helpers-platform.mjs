// Shared by the platform-admin tests (PLT-1 onwards): a PGlite database with a non-superuser table owner (like production), a seeded
// platform admin and two customers, and call(): the platform routes run as the aaas_platform login, the way the real server runs them.
import { pgliteDb } from './helpers-pg.mjs';
import { systemStore } from '../lib/tenancy.js';
import { platformRoutes } from '../lib/platform.js';
import { HttpError, hashPassword, checkPassword } from '../lib/backend.js';

export { HttpError };
export const A = 'alice@biz.test', B = 'bob@shop.test', STAFF = 'sam@biz.test', ROOT = 'root@platform.test', PW = 'correct-horse-battery-9';
export const secret = async () => 'test-secret';

export async function setup() {
  const d = await pgliteDb({ plainOwner: true });
  const so = systemStore(d.owner, 'seed');
  await so.put('as_users', JSON.stringify({
    [A]: { name: 'Alice', role: 'customer', hash: 'scrypt$SECRETHASH', joined: 3, keys: { openai: 'sk-secret' }, plan: 'standard' },
    [B]: { name: 'Bob', role: 'customer', hash: 'scrypt$SECRETHASH', joined: 2, suspended: true },
    [STAFF]: { name: 'Sam', role: 'customer', kind: 'staff', agency: A, agencyRole: 'member', hash: 'scrypt$SECRETHASH', joined: 4 },
    'admin@platform.test': { name: 'Admin', role: 'admin', hash: 'scrypt$SECRETHASH' },
  }), 1);
  await so.put('as_credits:' + A, JSON.stringify({ plan: 'standard', month: '2026-12', used: 10, extra: 5, trial: { granted: 0, used: 0 }, totals: { credits: 10, calls: 2 }, grants: [] }), 1);
  await d.q(`insert into aaas_platform_admins (email, name, hash) values ($1, 'Root', $2)`, [ROOT, hashPassword(PW)]);
  const pq = (text, params) => d.asRole('aaas_platform', () => d.q(text, params)); // what the platform process runs as
  const hits = new Map();
  const throttle = (k, max) => { if ((hits.get(k) || 0) >= max) throw new HttpError(429, 'rate_limited'); };
  const noteAttempt = (k) => hits.set(k, (hits.get(k) || 0) + 1);
  const call = async (method, path, { body, token, getQ = async () => pq } = {}) => {
    const u = new URL('http://x' + path);
    const headers = token ? { authorization: 'Bearer ' + token } : {};
    try { return { status: 200, d: await platformRoutes({ method, pathname: u.pathname, query: u.searchParams, headers, ip: '203.0.113.9', json: () => body || {}, secret, HttpError, checkPassword, hashPassword, throttle, noteAttempt, getQ }) }; }
    catch (e) { if (e instanceof HttpError) return { status: e.status, d: { code: e.code } }; throw e; }
  };
  const login = async () => (await call('POST', '/api/platform/login', { body: { email: ROOT, password: PW } })).d.token;
  return { d, pq, call, login };
}

