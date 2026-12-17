// PLT-3: a platform admin grants, adjusts and resets credits and sets an account's monthly allowance. Each action changes the live
// wallet row, appends one immutable ledger line and one admin audit line in a single transaction. Real PostgreSQL (PGlite).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { skip } from './helpers-pg.mjs';
import { setup, A, B, ROOT, PW } from './helpers-platform.mjs';
import { monthOf, view } from '../lib/credits.js';
import { systemStore } from '../lib/tenancy.js';

const M = monthOf();
const seed = { v: 1, plan: 'standard', trial: { granted: 0, used: 0 }, month: M, used: 10, extra: 5, tokens: { in: 100, out: 50, calls: 3 }, totals: { credits: 10, calls: 3 }, grants: [] };

async function boot(wallet = seed) {
  const s = await setup();
  const so = systemStore(s.d.owner, 'seed');
  if (wallet) await so.put('as_credits:' + A, JSON.stringify(wallet), 1);
  const token = await s.login();
  const wallet_ = async (e = A) => { const r = (await s.d.q('select v, ver from agentsphere_kv where k = $1', ['as_credits:' + e]))[0]; return r && { ...JSON.parse(r.v), _ver: Number(r.ver) }; };
  const post = (kind, body, tenant = A) => s.call('POST', `/api/platform/tenants/${encodeURIComponent(tenant)}/credits/${kind}`, { token, body: { password: PW, reason: 'support request 123', idempotency_key: crypto.randomUUID(), ...body } });
  const count = async (t) => (await s.d.q(`select count(*)::int as n from ${t}`))[0].n;
  return { ...s, so, token, wallet: wallet_, post, count };
}
const plain = ({ _ver, ...w }) => w;

test('PLT-3: grant, adjust, reset and allocation change the wallet, and each leaves one ledger line and one audit line', { skip }, async () => {
  const t = await boot();
  const g = await t.post('grant', { amount: 100 });
  assert.equal(g.status, 200, JSON.stringify(g.d));
  assert.equal(g.d.replayed, false); assert.equal(g.d.entry.kind, 'grant'); assert.equal(g.d.entry.delta, 100); assert.equal(g.d.entry.actor, ROOT);
  assert.deepEqual([g.d.entry.before_state.extra, g.d.entry.after_state.extra], [5, 105]);
  assert.equal((await t.wallet()).extra, 105);

  const low = await t.post('adjust', { amount: -200 });
  assert.equal(low.d.entry.delta, -105, 'a deduction never takes extra credits below zero, and the ledger records what was really taken');
  assert.equal((await t.wallet()).extra, 0);
  assert.equal((await t.post('adjust', { amount: 7 })).d.entry.delta, 7);

  const r = await t.post('reset', {});
  assert.equal(r.d.entry.delta, 10, 'the ledger shows the 10 used credits given back');
  const w = await t.wallet();
  assert.equal(w.used, 0); assert.deepEqual(w.tokens, { in: 0, out: 0, calls: 0 }); assert.equal(w.extra, 7);

  assert.equal((await t.post('allocation', { amount: 9000 })).status, 200);
  assert.equal(view(plain(await t.wallet())).monthly.allowance, 9000, 'the app now reads the account\'s own allowance');
  assert.equal((await t.post('allocation', { amount: null })).status, 200);
  assert.equal(view(plain(await t.wallet())).monthly.allowance, 500, 'cleared: back to the plan (Standard 500)');
  assert.equal((await t.wallet()).allowance, undefined);

  assert.equal(await t.count('aaas_credit_ledger'), 6);
  const audit = (await t.call('GET', '/api/platform/audit?action=credits_grant', { token: t.token })).d.rows;
  assert.equal(audit.length, 1); assert.equal(audit[0].tenant_email, A); assert.equal(audit[0].reason, 'support request 123'); assert.equal(audit[0].after.extra, 105);
  assert.equal((await t.d.q(`select count(*)::int as n from aaas_admin_audit where action like 'credits_%'`))[0].n, 6);
});

test('PLT-3: the same request key twice changes nothing the second time', { skip }, async () => {
  const t = await boot();
  const body = { amount: 40, idempotency_key: 'retry-key-0001' };
  const first = await t.post('grant', body), again = await t.post('grant', body);
  assert.equal(first.d.replayed, false); assert.equal(again.d.replayed, true);
  assert.equal(again.d.entry.id, first.d.entry.id);
  assert.equal((await t.wallet()).extra, 45, 'granted once');
  assert.equal(await t.count('aaas_credit_ledger'), 1);
  assert.equal((await t.post('grant', { amount: 40, idempotency_key: 'retry-key-0002' })).d.replayed, false, 'a new key is a new grant');
  assert.equal((await t.wallet()).extra, 85);
});

test('PLT-3: an account that never used credits gets a wallet the app can read (the free trial is topped up on its first read)', { skip }, async () => {
  const t = await boot();
  assert.equal(await t.wallet(B), undefined);
  assert.equal((await t.post('grant', { amount: 50 }, B)).status, 200);
  const w = await t.wallet(B);
  assert.equal(w.plan, 'free');
  assert.equal(view(plain(w)).left, 450, '400 free trial credits + the 50 granted');
});

test('PLT-3: a wallet still on last month is reset to this month with nothing to give back', { skip }, async () => {
  const t = await boot({ ...seed, month: '2020-01', used: 99 });
  const r = await t.post('reset', {});
  assert.equal(r.d.entry.delta, 0); assert.equal((await t.wallet()).month, M); assert.equal((await t.wallet()).used, 0);
});

test('PLT-3: nothing changes without a reason, a request key, a valid amount, a real account or the admin\'s password', { skip }, async () => {
  const t = await boot();
  const before = (await t.wallet())._ver;
  const bad = [
    ['grant', { amount: 5, reason: '  ' }, 400], ['grant', { amount: 5, idempotency_key: '' }, 400],
    ['grant', { amount: 0 }, 400], ['grant', { amount: 1.5 }, 400], ['grant', { amount: 1e7 }, 400], ['grant', { amount: 'lots' }, 400],
    ['adjust', { amount: 0 }, 400], ['allocation', { amount: -5 }, 400],
    ['grant', { amount: 5, password: 'wrong-password-123' }, 403], ['grant', { amount: 5, password: '' }, 403],
  ];
  for (const [kind, body, status] of bad) assert.equal((await t.post(kind, body)).status, status, kind + ' ' + JSON.stringify(body));
  assert.equal((await t.post('grant', { amount: 5 }, 'ghost@nowhere.test')).status, 404);
  assert.equal((await t.post('refund', { amount: 5 })).status, 404, 'unknown action');
  assert.equal((await t.wallet())._ver, before, 'the wallet was never written');
  assert.equal(await t.count('aaas_credit_ledger'), 0);
  assert.equal((await t.call('POST', `/api/platform/tenants/${A}/credits/grant`, { body: { password: PW, reason: 'x y z', idempotency_key: 'k-12345678', amount: 5 } })).status, 401, 'no token, no change');
});

test('PLT-3: the ledger is append-only, and neither the app login nor the platform login can write it', { skip }, async () => {
  const t = await boot();
  await t.post('grant', { amount: 1 });
  await assert.rejects(t.d.q(`update aaas_credit_ledger set delta = 999`), /append-only/);
  await assert.rejects(t.d.q('delete from aaas_credit_ledger'), /append-only/);
  await assert.rejects(t.d.q('truncate aaas_credit_ledger'), /append-only/);
  await t.d.asRole('aaas_app', async () => { await assert.rejects(t.d.q('select * from aaas_credit_ledger'), /permission denied/); });
  await assert.rejects(t.pq(`insert into aaas_credit_ledger (tenant_email, kind, actor, reason) values ('x', 'grant', 'x', 'x')`), /permission denied/);
  await t.d.asRole('aaas_app', async () => { await assert.rejects(t.d.q(`select plat_credit_post('${ROOT}', '', '${A}', 'grant', 5, '${M}', 'sneaky', 'k-1', '')`), /permission denied for function/); });
});

test('PLT-3: the app\'s own compare-and-swap writes and the platform function can alternate on the same wallet', { skip }, async () => {
  const t = await boot();
  await t.post('grant', { amount: 100 });
  await t.so.update('as_credits:' + A, (cur) => { const w = JSON.parse(cur); w.extra += 1; w.used += 2; return JSON.stringify(w); }); // what credits.js does on every AI call
  assert.equal((await t.wallet()).extra, 106);
  await t.post('adjust', { amount: 1 });
  const w = await t.wallet();
  assert.equal(w.extra, 107); assert.equal(w.used, 12, 'the platform write kept what the app had just written');
});

test('PLT-3: GET credits shows the wallet and the ledger, newest first, and pages', { skip }, async () => {
  const t = await boot();
  await t.post('grant', { amount: 1 }); await t.post('grant', { amount: 2 }); await t.post('allocation', { amount: 700 });
  const r = (await t.call('GET', `/api/platform/tenants/${A}/credits`, { token: t.token })).d;
  assert.deepEqual(r.rows.map((x) => x.kind), ['allocation', 'grant', 'grant']);
  assert.equal(r.wallet.allowance, 700); assert.equal(r.wallet.extra, 8); assert.equal(r.wallet.plan, 'standard');
  const page = (await t.call('GET', `/api/platform/tenants/${A}/credits?limit=1&before=${r.rows[0].id}`, { token: t.token })).d;
  assert.deepEqual(page.rows.map((x) => x.kind), ['grant']); assert.equal(page.rows[0].delta, 2);
  assert.equal((await t.call('GET', `/api/platform/tenants/${B}/credits`, { token: t.token })).d.wallet, null, 'an account with no wallet yet');
  assert.doesNotMatch(JSON.stringify(r), /hash/);
});
