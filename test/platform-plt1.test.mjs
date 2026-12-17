// PLT-1: the Platform Super Admin's identity, its separate database login, the append-only audit and the read-only tenant views.
// Real PostgreSQL (PGlite) with a non-superuser table owner, so Row-Level Security applies inside the plat_* functions like in production.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { pgliteDb, skip } from './helpers-pg.mjs';
import { systemStore } from '../lib/tenancy.js';
import { platformRoutes, signPlatformToken } from '../lib/platform.js';
import { HttpError, hashPassword, checkPassword } from '../lib/backend.js';

const A = 'alice@biz.test', B = 'bob@shop.test', STAFF = 'sam@biz.test', ROOT = 'root@platform.test', PW = 'correct-horse-battery-9';
const secret = async () => 'test-secret';

async function setup() {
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
    try { return { status: 200, d: await platformRoutes({ method, pathname: u.pathname, query: u.searchParams, headers, ip: '203.0.113.9', json: () => body || {}, secret, HttpError, checkPassword, throttle, noteAttempt, getQ }) }; }
    catch (e) { if (e instanceof HttpError) return { status: e.status, d: { code: e.code } }; throw e; }
  };
  const login = async () => (await call('POST', '/api/platform/login', { body: { email: ROOT, password: PW } })).d.token;
  return { d, pq, call, login };
}

test('PLT-1: the app login and PUBLIC cannot touch the platform tables or functions; the platform login has no table rights', { skip }, async () => {
  const { d, pq } = await setup();
  await d.asRole('aaas_app', async () => {
    await assert.rejects(d.q(`select plat_me('${ROOT}')`), /permission denied for function plat_me/);
    await assert.rejects(d.q('select * from aaas_platform_admins'), /permission denied/);
    await assert.rejects(d.q('select * from aaas_admin_audit'), /permission denied/);
  });
  assert.equal((await pq(`select plat_me('${ROOT}') as r`))[0].r.email, ROOT, 'the platform login may call the functions');
  await assert.rejects(pq('select count(*) from agentsphere_kv'), /permission denied/, 'no direct table rights: only the functions read across tenants');
  await assert.rejects(pq('select * from aaas_platform_admins'), /permission denied/);
  await assert.rejects(pq('insert into aaas_admin_audit (actor, action) values (\'x\', \'y\')'), /permission denied/);
  await assert.rejects(pq(`select plat_me('nobody@x.test')`), /not a platform admin/);
});

test('PLT-1: the audit table is append-only for every login, and system scope never outlives a plat_* call', { skip }, async () => {
  const { d, pq, call, login } = await setup();
  await call('GET', '/api/platform/tenants/' + A, { token: await login() }); // writes a tenant_view line
  await assert.rejects(d.q(`update aaas_admin_audit set action = 'x'`), /append-only/);
  await assert.rejects(d.q('delete from aaas_admin_audit'), /append-only/);
  await assert.rejects(d.q('truncate aaas_admin_audit'), /append-only/);
  assert.ok((await d.q('select count(*)::int as n from aaas_admin_audit'))[0].n >= 2);
  await d.asRole('aaas_owner', async () => assert.equal((await d.q('select count(*)::int as n from agentsphere_kv'))[0].n, 0, 'the owner itself is under RLS here, so the function must set its own scope'));
  // one transaction: the function sets system scope for itself and puts it back
  await d.pg.transaction(async (t) => {
    await t.exec('set local role aaas_platform');
    assert.equal((await t.query(`select plat_list_tenants('${ROOT}', '', 10, 0) as r`)).rows[0].r.total, 2);
    assert.equal((await t.query(`select coalesce(current_setting('app.scope', true), '') as s`)).rows[0].s, '');
  });
});

test('PLT-1: platform sign-in, token separation and revocation', { skip }, async () => {
  const { d, call, login } = await setup();
  assert.equal((await call('POST', '/api/platform/login', { body: { email: ROOT, password: 'wrong-password-123' } })).status, 401);
  assert.equal((await call('POST', '/api/platform/login', { body: { email: 'ghost@x.test', password: PW } })).status, 401, 'an unknown email looks the same');
  const token = await login();
  assert.equal((await call('GET', '/api/platform/me', { token })).d.admin.email, ROOT);
  assert.equal((await call('GET', '/api/platform/me')).status, 401);
  // a tenant-style token (signed with the plain session secret) is not valid here, and the platform signature is not the tenant one
  const body = Buffer.from(JSON.stringify({ t: 'pa', e: ROOT, x: Date.now() + 9e5 })).toString('base64url');
  const tenantStyle = body + '.' + crypto.createHmac('sha256', 'test-secret').update(body).digest('base64url');
  assert.equal((await call('GET', '/api/platform/me', { token: tenantStyle })).status, 401);
  assert.notEqual(token.split('.')[1], crypto.createHmac('sha256', 'test-secret').update(token.split('.')[0]).digest('base64url'), 'a platform token fails the tenant check');
  const old = await signPlatformToken(secret, ROOT, Date.now() - 31 * 60e3);
  assert.equal((await call('GET', '/api/platform/me', { token: old })).status, 401, 'expires after 30 minutes');
  // an admin whose email is not in the table gets no access even with a validly signed token
  assert.equal((await call('GET', '/api/platform/me', { token: await signPlatformToken(secret, 'admin@platform.test') })).status, 403, 'the tenant admin role is not a platform admin');
  await d.q('update aaas_platform_admins set active = false');
  assert.equal((await call('GET', '/api/platform/me', { token })).status, 403, 'deactivating takes effect on the next request');
  assert.equal((await call('POST', '/api/platform/login', { body: { email: ROOT, password: PW } })).status, 401);
});

test('PLT-1: sign-ins are throttled', { skip }, async () => {
  const { call } = await setup();
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/api/platform/login', { body: { email: ROOT, password: 'wrong-password-' + i } })).status, 401);
  assert.equal((await call('POST', '/api/platform/login', { body: { email: ROOT, password: PW } })).status, 429);
});

test('PLT-1: tenants list and detail show accounts across tenants, never hashes or keys, and each detail view is audited', { skip }, async () => {
  const { call, login } = await setup();
  const token = await login();
  const list = (await call('GET', '/api/platform/tenants', { token })).d;
  assert.equal(list.total, 2, 'staff logins and platform admins are not tenants');
  assert.deepEqual(list.rows.map((r) => r.email), [A, B], 'newest first');
  assert.equal(list.rows[0].wallet_plan, 'standard');
  assert.equal(list.rows[1].suspended, true);
  assert.deepEqual((await call('GET', '/api/platform/tenants?q=bob', { token })).d.rows.map((r) => r.email), [B]);
  assert.equal((await call('GET', '/api/platform/tenants?limit=1&offset=1', { token })).d.rows[0].email, B);
  const detail = (await call('GET', '/api/platform/tenants/' + encodeURIComponent(A), { token })).d;
  assert.equal(detail.account.name, 'Alice');
  assert.deepEqual(detail.members.map((m) => m.email), [STAFF]);
  assert.equal(detail.wallet.extra, 5);
  assert.doesNotMatch(JSON.stringify([list, detail]), /SECRETHASH|sk-secret|hash/, 'no password hash or AI key leaves the database');
  assert.equal((await call('GET', '/api/platform/tenants/nobody@x.test', { token })).status, 404);
  const audit = (await call('GET', '/api/platform/audit?action=tenant_view', { token })).d.rows;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor, ROOT); assert.equal(audit[0].tenant_email, A); assert.equal(audit[0].actor_ip, '203.0.113.9');
  const all = (await call('GET', '/api/platform/audit', { token })).d.rows;
  assert.ok(all[0].id > all[all.length - 1].id, 'newest first');
  assert.ok(all.some((r) => r.action === 'platform_login'));
});

test('PLT-1: a real server on the file store (no PostgreSQL) answers 501 on platform routes and still serves tenants', async () => {
  const { startServer } = await import('./helpers.mjs');
  const s = await startServer();
  try {
    assert.equal((await s.api('/api/platform/me')).status, 501);
    assert.equal((await s.api('/api/platform/login', { email: ROOT, password: PW })).status, 501);
    assert.equal((await s.api('/api/health')).status, 200);
  } finally { await s.stop(); }
});

test('PLT-1: without a platform database login every platform route answers 501', { skip }, async () => {
  const { call } = await setup();
  assert.equal((await call('GET', '/api/platform/me', { getQ: async () => null })).status, 501);
  assert.equal((await call('POST', '/api/platform/login', { body: {}, getQ: async () => null })).status, 501);
});
