// PLT-0: a real PostgreSQL (PGlite, PG 18 in WebAssembly) for tests that need roles, grants, Row-Level Security and
// SECURITY DEFINER functions: the file store used by test/helpers.mjs has none of these.
//   const { pgliteDb, skip } = await import('./helpers-pg.mjs');
//   test('…', { skip }, async () => { const d = await pgliteDb(); await d.asRole('aaas_app', async () => { … }); });
// Statements run one at a time (PGlite has a single connection), so parallel calls queue instead of interleaving.
import { sqlStore, appRoleSql, applyGrants } from '../lib/db.js';

let PGlite = null;
try { ({ PGlite } = await import('@electric-sql/pglite')); } catch { /* skipped by the tests */ }
export const skip = !PGlite && 'install devDependencies (@electric-sql/pglite)';

// → { pg, q, tx, owner, asRole(role, fn) }
//   q(text, params)        rows, no tenant context (what a bare login sees under RLS)
//   tx(pre, text, params)  rows, with the tenant context statement `pre` in the same transaction (what lib/db.js does)
//   owner                  the migrated store (sqlStore) built with the superuser login, so it can run the migrations
//   asRole(role, fn)       runs fn() with `set role <role>` and always resets it, even when fn throws
export async function pgliteDb({ appRole = 'aaas_app' } = {}) {
  if (!PGlite) throw new Error(skip);
  const pg = new PGlite();
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  const q = (text, params = []) => serial(async () => (await pg.query(text, params)).rows);
  const tx = (pre, text, params = []) => serial(() => pg.transaction(async (t) => { await t.exec(pre); return (await t.query(text, params)).rows; }));
  const owner = sqlStore(q, { tx });
  await owner.init();
  if (appRole) { for (const text of appRoleSql(appRole)) await q(text); await applyGrants(q, appRole); }
  const asRole = async (role, fn) => {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error('bad role name');
    await q(`set role ${role}`);
    try { return await fn(); } finally { await q('reset role'); }
  };
  return { pg, q, tx, owner, asRole };
}
