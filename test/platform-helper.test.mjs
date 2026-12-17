// PLT-0: the PGlite helper that the platform-admin tests (PLT-1 onwards) build on works as the real thing:
// the app login is under Row-Level Security, cannot change the schema, and a role switch is always undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pgliteDb, skip } from './helpers-pg.mjs';
import { systemStore } from '../lib/tenancy.js';
import { rlsProblems } from '../lib/db.js';

const A = 'alice@biz.test', B = 'bob@shop.test';

test('PLT-0: pgliteDb gives a migrated database and an app login that is under RLS', { skip }, async () => {
  const d = await pgliteDb();
  const so = systemStore(d.owner, 'seed');
  await so.put('as_data:' + A, '{"a":1}', 1);
  await so.put('as_data:' + B, '{"b":1}', 1);
  assert.equal((await d.q('select count(*)::int as n from agentsphere_kv'))[0].n, 2, 'the superuser sees every row');

  await d.asRole('aaas_app', async () => {
    assert.deepEqual(await rlsProblems(d.q), [], 'the app login is not exempt from RLS');
    assert.equal((await d.q('select count(*)::int as n from agentsphere_kv'))[0].n, 0, 'no tenant context: nothing is visible');
    await assert.rejects(d.q('alter table agentsphere_kv disable row level security'), /must be owner/);
  });
  assert.equal((await d.q('select current_user as u'))[0].u, (await d.q('select session_user as u'))[0].u, 'the role is reset after asRole');
});

test('PLT-0: asRole resets the role even when the callback throws', { skip }, async () => {
  const d = await pgliteDb();
  const before = (await d.q('select current_user as u'))[0].u;
  await assert.rejects(d.asRole('aaas_app', async () => { throw new Error('boom'); }), /boom/);
  assert.equal((await d.q('select current_user as u'))[0].u, before);
  await assert.rejects(d.asRole('bad role; drop table x', async () => {}), /bad role name/);
});
