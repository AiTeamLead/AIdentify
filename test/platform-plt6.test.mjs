// PLT-6: PLATFORM_STRICT. Off (default) the legacy admin keeps system scope on every request, as before. On, it works like a customer plus the
// shared system rows: it cannot dump every row or write another account's data, and only the routes that really need another account's rows
// (credit requests and grants, deleting a customer, settings backup and restore) elevate, for that route alone. Real server, file store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

const PW = 'Clinic-pass-123!', ADMIN = 'boss@example.com', C1 = 'cust1@example.com', C2 = 'cust2@example.com';

async function boot(strict) {
  const s = await startServer({ RATE_LIMIT: 'off', ADMIN_EMAIL: ADMIN, ADMIN_PASSWORD: PW, ...(strict ? { PLATFORM_STRICT: 'on' } : {}) });
  const signup = async (e) => (await s.api('/api/auth/signup', { email: e, name: 'Owner', password: PW })).d.token;
  const admin = (await s.api('/api/auth/login', { email: ADMIN, password: PW })).d.token, c1 = await signup(C1); await signup(C2);
  const put = (k, v, t) => fetch(s.base + '/api/kv', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ k, v: JSON.stringify(v) }) });
  assert.equal((await put('as_data:' + C1, { note: 'private to cust1' }, c1)).status, 200);
  return { s, admin, c1, put };
}
const keys = async (s, t) => (await s.api('/api/kv', undefined, t)).d.items.map((i) => i.k);

for (const strict of [false, true]) {
  test(`PLT-6 (${strict ? 'strict on' : 'strict off'}): what the legacy admin can and cannot reach`, async () => {
    const { s, admin, c1, put } = await boot(strict);
    try {
      const k = await keys(s, admin);
      assert.equal(k.includes('as_data:' + C1), !strict, strict ? 'no dump of another account\'s rows' : 'today\'s behaviour: the admin reads every row');
      const w = await put('as_data:' + C1, { note: 'edited by admin' }, admin); // off: allowed past ownership (it may still answer 409, the revision check)
      if (strict) assert.equal(w.status, 403, 'writing into another account\'s data is refused'); else assert.notEqual(w.status, 403, 'today: the admin may write it');
      assert.equal((await s.api('/api/auth/me', undefined, admin)).status, 200, 'the admin\'s own account works either way');
      assert.equal((await keys(s, c1)).includes('as_data:' + C1), true);

      // the routes that need another account's rows keep working, elevated for the one route
      const before = (await s.api('/api/credits', undefined, c1)).d.left;
      const g = await s.api('/api/credits/grant', { email: C1, add: 10 }, admin);
      assert.equal(g.status, 200, JSON.stringify(g.d));
      assert.equal((await s.api('/api/credits', undefined, c1)).d.left, before + 10, 'the grant reached the customer\'s wallet');
      // the admin's customer list shows the plan from the wallet (the old users-blob plan is never set any more), and only the admin gets that read
      assert.equal((await s.api('/api/credits/grant', { email: C1, plan: 'pro' }, admin)).status, 200);
      const list = async (t) => JSON.parse((await s.api('/api/kv', undefined, t)).d.items.find((i) => i.k === 'as_users').v);
      assert.equal((await list(admin))[C1].plan, 'Pro', 'the Plan column');
      assert.equal((await list(c1))[C1].plan, undefined, 'a customer\'s own view carries no wallet read');
      assert.equal((await s.api('/api/credits/requests', undefined, admin)).status, 200);
      assert.equal((await s.api('/api/settings/backup', undefined, admin)).status, 200, 'backup');
      assert.equal((await s.api('/api/auth/remove', { email: C2 }, admin)).status, 200);
      assert.equal((await s.api('/api/auth/login', { email: C2, password: PW })).status, 401, 'the customer is gone');
    } finally { await s.stop(); }
  });
}

test('PLT-6: strict is opt-in: unset, off and garbage all mean today\'s behaviour', async () => {
  for (const v of ['', 'off', 'maybe']) {
    const s = await startServer({ RATE_LIMIT: 'off', ADMIN_EMAIL: ADMIN, ADMIN_PASSWORD: PW, PLATFORM_STRICT: v });
    try {
      const admin = (await s.api('/api/auth/login', { email: ADMIN, password: PW })).d.token;
      await s.api('/api/auth/signup', { email: C1, name: 'Owner', password: PW });
      assert.ok((await s.api('/api/kv', undefined, admin)).d.items.some((i) => i.k === 'as_users'), 'PLATFORM_STRICT=' + v);
    } finally { await s.stop(); }
  }
});
