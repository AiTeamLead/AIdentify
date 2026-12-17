// PLT-4.1: a platform admin creates a tenant, adds a team login to an Enterprise workspace (seat limit from the plan) and removes a login.
// Real PostgreSQL (PGlite). Passwords are made by the route; the temporary one is returned once and must verify against the stored hash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { skip } from './helpers-pg.mjs';
import { setup, A, B, STAFF, ROOT, PW } from './helpers-platform.mjs';
import { checkPassword } from '../lib/backend.js';
import { systemStore } from '../lib/tenancy.js';
import { monthOf, view } from '../lib/credits.js';

async function boot() {
  const s = await setup(), token = await s.login(), so = systemStore(s.d.owner, 'seed');
  await so.put('as_ag:' + A, JSON.stringify({ name: 'Desk' }), 1); // Alice has created her team workspace
  await so.put('as_data:' + STAFF, JSON.stringify({ agents: [1, 2] }), 1);
  const users = async () => JSON.parse((await s.d.q(`select v from agentsphere_kv where k = 'as_users'`))[0].v);
  const wallet = async (e) => { const r = (await s.d.q('select v from agentsphere_kv where k = $1', ['as_credits:' + e]))[0]; return r && JSON.parse(r.v); };
  const body = (b) => ({ password: PW, reason: 'asked by the owner', ...b });
  const call = (path, b, method = 'POST') => s.call(method, '/api/platform' + path, { token, body: body(b) });
  const create = (b) => call('/tenants', { idempotency_key: crypto.randomUUID(), name: 'New Co', plan: 'pro', email: 'new@biz.test', ...b });
  const add = (b, tenant = A) => call(`/tenants/${encodeURIComponent(tenant)}/users`, { name: 'Pat', role: 'member', ...b });
  const remove = (user, tenant = A) => call(`/tenants/${encodeURIComponent(tenant)}/users/remove`, { user });
  const setPlan = (plan) => call(`/tenants/${A}/plan`, { plan, idempotency_key: crypto.randomUUID() });
  const audit = async (action) => (await s.call('GET', '/api/platform/audit?limit=50&action=' + action, { token })).d.rows;
  return { ...s, token, post: call, users, wallet, create, add, remove, setPlan, audit, so };
}

test('PLT-4.1: creating a tenant makes a login with a temporary password, a wallet on the chosen plan, a ledger line and an audit line', { skip }, async () => {
  const t = await boot();
  const r = await t.create({});
  assert.equal(r.status, 200, JSON.stringify(r.d));
  assert.equal(r.d.email, 'new@biz.test'); assert.equal(r.d.plan, 'pro'); assert.equal(r.d.replayed, false); assert.match(r.d.temp, /^[A-Za-z0-9_-]{12}$/);
  assert.doesNotMatch(JSON.stringify(r.d), /scrypt/, 'the hash is never returned');
  const u = (await t.users())['new@biz.test'];
  assert.deepEqual([u.name, u.role, u.sv], ['New Co', 'customer', 1]); assert.equal(u.kind, undefined); assert.equal(u.agency, undefined);
  assert.equal(checkPassword(r.d.temp, u.hash), true, 'the temporary password signs the new owner in');
  const w = await t.wallet('new@biz.test'); assert.equal(w.plan, 'pro'); assert.equal(view(w).monthly.allowance, 2500); assert.equal(w.month, monthOf());
  const a = (await t.audit('tenant_create'))[0]; assert.equal(a.tenant_email, 'new@biz.test'); assert.equal(a.after.plan, 'pro'); assert.equal(a.actor, ROOT);
  const led = (await t.call('GET', '/api/platform/tenants/new@biz.test/credits', { token: t.token })).d; assert.equal(led.rows[0].kind, 'plan'); assert.equal(led.wallet.plan, 'pro');
  assert.equal((await t.users())[A].name, 'Alice', 'other accounts are untouched');
});

test('PLT-4.1: the same request key twice creates one tenant and returns no second password; a taken email, a bad email, plan or password are refused', { skip }, async () => {
  const t = await boot();
  const key = { idempotency_key: 'create-key-0001' };
  const first = await t.create(key), again = await t.create(key);
  assert.equal(again.d.replayed, true); assert.equal(again.d.temp, undefined);
  assert.equal(checkPassword(first.d.temp, (await t.users())['new@biz.test'].hash), true, 'the first password still works');
  const before = JSON.stringify(await t.users());
  for (const [b, status] of [[{ email: A }, 409], [{ email: 'Alice@Biz.test' }, 409], [{ email: 'not-an-email' }, 400], [{ email: 'a b@x.co' }, 400], [{ name: ' ' }, 400], [{ plan: 'gold' }, 400],
    [{ reason: ' ' }, 400], [{ idempotency_key: '' }, 400], [{ password: 'wrong-password-123' }, 403], [{ password: '' }, 403]]) assert.equal((await t.create({ email: 'x@biz.test', ...b })).status, status, JSON.stringify(b));
  assert.equal(JSON.stringify(await t.users()), before, 'nothing was written');
  assert.equal((await t.call('POST', '/api/platform/tenants', { body: { password: PW, reason: 'a b c', idempotency_key: 'k-12345678', email: 'q@biz.test', name: 'Q', plan: 'free' } })).status, 401, 'no token, no tenant');
});

test('PLT-4.1: adding a login needs the owner\'s team workspace, makes a staff login that can sign in, and stops at the plan\'s seat limit', { skip }, async () => {
  const t = await boot();
  assert.equal((await t.add({ email: 'x@biz.test' }, B)).status, 400, 'Bob has no team workspace yet');
  const r = await t.add({ email: 'Pat@Biz.test' });
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.email, 'pat@biz.test'); assert.equal(r.d.seats, null, 'Standard has no seat limit: uncapped, as in the app');
  const u = (await t.users())['pat@biz.test'];
  assert.deepEqual([u.kind, u.agency, u.agencyRole, u.role, u.sv], ['staff', A, 'member', 'customer', 1]); assert.equal(checkPassword(r.d.temp, u.hash), true);
  assert.equal((await t.add({ email: 'pat@biz.test' })).status, 409);
  assert.equal((await t.add({ email: 'r@biz.test', role: 'owner' })).status, 400);
  assert.equal((await t.add({ email: 'x@biz.test' }, STAFF)).status, 400, 'not onto a team login');
  assert.equal((await t.add({ email: 'x@biz.test' }, 'ghost@nowhere.test')).status, 404);
  assert.equal((await t.add({ email: 'x@biz.test' }, 'admin@platform.test')).status, 404, 'a staff admin login is no tenant');

  assert.equal((await t.setPlan('enterprise')).status, 200); // Sam and Pat hold 2 of 5 seats
  const added = [];
  for (let i = 1; i <= 3; i++) { const x = await t.add({ email: `m${i}@biz.test`, role: i === 1 ? 'admin' : 'member' }); assert.equal(x.status, 200, JSON.stringify(x.d)); assert.equal(x.d.seats, 5); added.push(x.d.email); }
  const full = await t.add({ email: 'm4@biz.test' });
  assert.equal(full.status, 402, JSON.stringify(full.d)); assert.equal(full.d.code, 'seat_limit');
  assert.equal((await t.users())['m4@biz.test'], undefined);
  assert.equal((await t.remove('m3@biz.test')).status, 200);
  assert.equal((await t.add({ email: 'm4@biz.test' })).status, 200, 'removing a login frees its seat');
  assert.equal((await t.audit('user_add')).length, 5, 'pat, m1, m2, m3 and m4: the refused add left no audit line');
});

test('PLT-4.1: removing a login ends it but keeps its data, and only works on a staff login or client of that workspace', { skip }, async () => {
  const t = await boot();
  const noReason = await t.post(`/tenants/${A}/users/remove`, { user: STAFF, reason: ' ' });
  assert.equal(noReason.status, 400); assert.ok((await t.users())[STAFF], 'a blank reason removes nothing');
  const bad = await t.post(`/tenants/${A}/users/remove`, { user: STAFF, password: 'wrong-password-123' });
  assert.equal(bad.status, 403); assert.ok((await t.users())[STAFF]);
  const r = await t.remove(STAFF, A);
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.deepEqual(r.d, { removed: STAFF });
  const u = await t.users(); assert.equal(u[STAFF], undefined); assert.equal(u[A].name, 'Alice'); assert.ok(u[B] && u['admin@platform.test']);
  assert.equal((await t.d.q(`select count(*)::int as n from agentsphere_kv where k = 'as_data:${STAFF}'`))[0].n, 1, 'its data is kept');
  const a = (await t.audit('user_remove'))[0]; assert.equal(a.tenant_email, A); assert.equal(a.target_email, STAFF); assert.equal(a.before.kind, 'staff');
  for (const [user, tenant] of [[A, A], [STAFF, A], [B, A], ['admin@platform.test', A], ['', A], ['ghost@x.co', A]]) assert.equal((await t.remove(user, tenant)).status, 404, `${user} from ${tenant}`);
  assert.equal((await t.users())[A].name, 'Alice', 'an owner can never be removed from here');
});

test('PLT-4.1: the app login cannot call the create, add or remove functions', { skip }, async () => {
  const t = await boot();
  await t.d.asRole('aaas_app', async () => {
    await assert.rejects(t.d.q(`select plat_tenant_create('${ROOT}', '', 'z@biz.test', 'Z', 'scrypt$00$00', 'pro', '${monthOf()}', 'sneaky', 'k-1', '')`), /permission denied for function/);
    await assert.rejects(t.d.q(`select plat_user_add('${ROOT}', '', '${A}', 'z@biz.test', 'Z', 'member', 'scrypt$00$00', null, 'sneaky', '')`), /permission denied for function/);
    await assert.rejects(t.d.q(`select plat_user_remove('${ROOT}', '', '${A}', '${STAFF}', 'sneaky', '')`), /permission denied for function/);
  });
});
