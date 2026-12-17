// PLT-2.1: a platform admin assigns a plan. The plan lives only in the credit wallet, so this changes the wallet, appends one ledger line (kind 'plan')
// and one audit line in a single transaction. Real PostgreSQL (PGlite).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { skip } from './helpers-pg.mjs';
import { setup, A, B, ROOT, PW } from './helpers-platform.mjs';
import { monthOf, view } from '../lib/credits.js';

async function boot() {
  const s = await setup(), token = await s.login();
  const wallet = async (e = A) => { const r = (await s.d.q('select v from agentsphere_kv where k = $1', ['as_credits:' + e]))[0]; return r && JSON.parse(r.v); };
  const post = (plan, body = {}, tenant = A) => s.call('POST', `/api/platform/tenants/${encodeURIComponent(tenant)}/plan`, { token, body: { password: PW, reason: 'upgrade paid by bank transfer', idempotency_key: crypto.randomUUID(), plan, ...body } });
  return { ...s, token, wallet, post };
}

test('PLT-2.1: assigning a plan changes the wallet and leaves one ledger line and one audit line', { skip }, async () => {
  const t = await boot();
  assert.equal((await t.wallet()).plan, 'standard');
  const r = await t.post('enterprise');
  assert.equal(r.status, 200, JSON.stringify(r.d));
  assert.equal(r.d.replayed, false); assert.equal(r.d.entry.kind, 'plan'); assert.equal(r.d.entry.actor, ROOT); assert.equal(r.d.entry.delta, 0);
  assert.deepEqual([r.d.entry.before_state.plan, r.d.entry.after_state.plan], ['standard', 'enterprise']);
  const w = await t.wallet(); assert.equal(w.plan, 'enterprise'); assert.equal(w.used, 10, 'usage and credits are kept');
  assert.equal(view(w).monthly.allowance, 5000, 'the app now reads the Enterprise allowance');
  const audit = (await t.call('GET', '/api/platform/audit?action=plan_change', { token: t.token })).d.rows;
  assert.equal(audit.length, 1); assert.equal(audit[0].tenant_email, A); assert.equal(audit[0].reason, 'upgrade paid by bank transfer'); assert.equal(audit[0].after.plan, 'enterprise');
  const led = (await t.call('GET', `/api/platform/tenants/${A}/credits`, { token: t.token })).d;
  assert.equal(led.rows[0].kind, 'plan'); assert.equal(led.wallet.plan, 'enterprise');
});

test('PLT-2.1: an old plan id is stored under the current one, an unknown plan is refused, and a repeated key changes nothing', { skip }, async () => {
  const t = await boot();
  assert.equal((await t.post('agency')).status, 200); assert.equal((await t.wallet()).plan, 'enterprise', 'premium and agency are stored as pro and enterprise');
  assert.equal((await t.post(' PRO ')).status, 200); assert.equal((await t.wallet()).plan, 'pro');
  assert.equal((await t.post('gold')).status, 400); assert.equal((await t.post('')).status, 400); assert.equal((await t.post('pro; drop table x')).status, 400);
  const key = { idempotency_key: 'plan-key-0001' };
  const first = await t.post('free', key), again = await t.post('enterprise', key);
  assert.equal(again.d.replayed, true); assert.equal(again.d.entry.id, first.d.entry.id);
  assert.equal((await t.wallet()).plan, 'free', 'the second request with the same key did not apply');
});

test('PLT-2.1: nothing changes without a reason, a key, the admin\'s password or a real account; an account with no wallet gets one', { skip }, async () => {
  const t = await boot();
  const ver = (await t.d.q(`select ver from agentsphere_kv where k = 'as_credits:${A}'`))[0].ver;
  for (const [body, status] of [[{ reason: ' ' }, 400], [{ idempotency_key: '' }, 400], [{ password: 'wrong-password-123' }, 403], [{ password: '' }, 403]]) assert.equal((await t.post('pro', body)).status, status, JSON.stringify(body));
  assert.equal((await t.post('pro', {}, 'ghost@nowhere.test')).status, 404);
  assert.equal((await t.call('POST', `/api/platform/tenants/${A}/plan`, { body: { password: PW, reason: 'x y z', idempotency_key: 'k-12345678', plan: 'pro' } })).status, 401);
  assert.equal((await t.d.q(`select ver from agentsphere_kv where k = 'as_credits:${A}'`))[0].ver, ver, 'the wallet was never written');
  assert.equal(await t.wallet(B), undefined);
  assert.equal((await t.post('pro', {}, B)).status, 200);
  const w = await t.wallet(B); assert.equal(w.plan, 'pro'); assert.equal(w.month, monthOf());
  assert.equal(view(w).monthly.allowance, 2500);
});

test('PLT-2.1: the plan list comes from lib/pricing.js, and the app login cannot call the function', { skip }, async () => {
  const t = await boot();
  assert.deepEqual((await t.call('GET', '/api/platform/plans', { token: t.token })).d.plans.map((p) => p.id), ['free', 'standard', 'pro', 'enterprise']);
  assert.equal((await t.call('GET', '/api/platform/plans')).status, 401);
  await t.d.asRole('aaas_app', async () => { await assert.rejects(t.d.q(`select plat_set_plan('${ROOT}', '', '${A}', 'pro', '${monthOf()}', 'sneaky', 'k-1', '')`), /permission denied for function/); });
});
