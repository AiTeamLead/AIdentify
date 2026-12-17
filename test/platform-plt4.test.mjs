// PLT-4: a platform admin suspends and reactivates a whole workspace (owner, staff, clients) or one login, through the same "suspended" flag
// the three sign-in gates already check. Real PostgreSQL (PGlite). Seat limits are tested in credits.test.mjs (they run in the app, not the platform login).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skip } from './helpers-pg.mjs';
import { setup, A, B, STAFF, PW } from './helpers-platform.mjs';
import { systemStore } from '../lib/tenancy.js';

const CLIENT = 'cora@biz.test';
async function boot() {
  const s = await setup();
  const so = systemStore(s.d.owner, 'seed');
  await so.update('as_users', (cur) => { const u = JSON.parse(cur); u[CLIENT] = { name: 'Cora', role: 'customer', kind: 'client', agency: A, hash: 'scrypt$x' }; return JSON.stringify(u); });
  const token = await s.login();
  const users = async () => JSON.parse((await s.d.q(`select v from agentsphere_kv where k = 'as_users'`))[0].v);
  const post = (kind, tenant, body = {}) => s.call('POST', `/api/platform/tenants/${encodeURIComponent(tenant)}/${kind}`, { token, body: { password: PW, reason: 'unpaid invoice', ...body } });
  return { ...s, token, users, post };
}

test('PLT-4: suspending a workspace covers the owner, staff and clients, and nobody else', { skip }, async () => {
  const t = await boot();
  const r = await t.post('suspend', A);
  assert.equal(r.status, 200, JSON.stringify(r.d));
  assert.deepEqual(r.d.changed.sort(), [A, CLIENT, STAFF].sort());
  const u = await t.users();
  for (const e of [A, STAFF, CLIENT]) { assert.equal(u[e].suspended, true, e); assert.equal(u[e].suspendedBy, 'platform', e); }
  assert.equal(u[B].suspendedBy, undefined, 'another workspace is untouched');
  assert.equal(u['admin@platform.test'].suspended, undefined);
  assert.equal(u[A].name, 'Alice', 'the rest of the record is kept');
  const again = await t.post('suspend', A);
  assert.deepEqual(again.d.changed, []); assert.equal(again.d.unchanged, 3, 'suspending twice changes nothing');
});

test('PLT-4: reactivating lifts only the platform\'s own suspensions', { skip }, async () => {
  const t = await boot();
  assert.equal((await t.users())[B].suspended, true, 'Bob was suspended by someone else');
  const r = await t.post('reactivate', B);
  assert.deepEqual(r.d.changed, [], 'not the platform\'s suspension: left alone');
  assert.equal((await t.users())[B].suspended, true);
  await t.post('suspend', A); await t.post('reactivate', A);
  const u = await t.users();
  for (const e of [A, STAFF, CLIENT]) { assert.equal(u[e].suspended, false, e); assert.equal(u[e].suspendedBy, undefined, e); }
  assert.equal(u[A].hash, 'scrypt$SECRETHASH', 'the password hash is untouched');
});

test('PLT-4: one login can be deactivated and reactivated on its own', { skip }, async () => {
  const t = await boot();
  assert.deepEqual((await t.post('suspend', A, { user: STAFF })).d.changed, [STAFF]);
  let u = await t.users(); assert.equal(u[STAFF].suspended, true); assert.equal(u[A].suspended, undefined);
  assert.deepEqual((await t.post('reactivate', A, { user: STAFF })).d.changed, [STAFF]);
  u = await t.users(); assert.equal(u[STAFF].suspended, false);
  assert.equal((await t.post('suspend', A, { user: B })).status, 404, 'a login from another workspace is not in this one');
});

test('PLT-4: each change leaves an audit line; bad requests change nothing', { skip }, async () => {
  const t = await boot();
  await t.post('suspend', A); await t.post('suspend', A, { user: STAFF }); await t.post('reactivate', A);
  const rows = (await t.call('GET', '/api/platform/audit?limit=20', { token: t.token })).d.rows.filter((r) => /^(tenant|user)_/.test(r.action));
  assert.deepEqual(rows.map((r) => r.action).reverse(), ['tenant_suspend', 'user_deactivate', 'tenant_reactivate']);
  assert.equal(rows[0].reason, 'unpaid invoice'); assert.equal(rows[0].tenant_email, A); assert.deepEqual(rows[0].after.users.sort(), [A, CLIENT, STAFF].sort());
  const before = JSON.stringify(await t.users());
  assert.equal((await t.post('suspend', A, { reason: ' ' })).status, 400);
  assert.equal((await t.post('suspend', A, { password: 'wrong-password-123' })).status, 403);
  assert.equal((await t.post('suspend', 'ghost@nowhere.test')).status, 404);
  assert.equal((await t.post('suspend', 'admin@platform.test')).status, 404, 'a staff admin login is never suspended from here');
  assert.equal((await t.call('POST', `/api/platform/tenants/${A}/suspend`, { body: { password: PW, reason: 'x y z' } })).status, 401);
  assert.equal(JSON.stringify(await t.users()), before);
});

test('PLT-4: the app login cannot call the suspend function', { skip }, async () => {
  const t = await boot();
  await t.d.asRole('aaas_app', async () => { await assert.rejects(t.d.q(`select plat_set_suspended('root@platform.test', '', '${A}', '', true, 'sneaky', '')`), /permission denied for function/); });
});
