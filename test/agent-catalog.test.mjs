// CAT-1: the agent catalog keeps the agent's JSON TEMPLATE only (name, purpose, type, designed app). Never knowledge documents,
// requirements text, records, files, contacts or secrets. The page and the server run the same file (lib/agent-catalog.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

await import('../lib/agent-catalog.js');
const C = globalThis.AgentCatalog;

const BP = () => ({
  app: 'Tracker app',
  entities: [
    { key: 'lead', name: 'Lead', plural: 'Leads', title: ['name'], dupe: ['email'], statuses: ['New', 'Won'], fields: [{ k: 'name', label: 'Name', type: 'text', req: true }, { k: 'stage', label: 'Stage', type: 'select', opts: ['Cold', 'Warm'] }] },
    { key: 'deal', name: 'Deal', plural: 'Deals', title: ['name'], statuses: ['Open'], fields: [{ k: 'name', label: 'Name', type: 'text' }] },
  ],
  rules: [{ title: 'Follow up', text: 'Call within a day. Escalate to boss@acme.example or +91 98765 43210. Key sk-ant-abcdef123456.' }],
  convert: [{ from: 'lead', to: 'deal', done: 'Converted', map: { name: 'name' } }],
});
// a live agent full of everything that must NOT reach the catalog
const live = (name = 'Marketing Agent') => ({
  id: 7, name, label: 'Growth', kind: 'app', d: 'Runs campaigns', bp: BP(),
  kb: [{ id: 1, title: 'Prices', text: 'Braces cost 45000', src: 'learned' }, { id: 2, title: 'Requirements (as given)', text: 'x'.repeat(5000), src: 'generated' }],
  db: { lead: [{ id: 1, name: 'Ravi', email: 'ravi@x.example' }] }, recs: [{ name: 'Ravi' }], slips: [{ id: 's' }], deploys: [{ at: 1 }], deploy: { url: 'https://x' }, forms: [{ id: 'f' }],
  token: 'secret-token', status: 'active', custom: true,
});

test('template: only the allowed keys; no knowledge, requirements, records, files, contacts or secrets', () => {
  const t = C.templateFrom(live(), 'chief');
  assert.deepEqual(Object.keys(t).sort(), [...C.KEYS].sort());
  const all = JSON.stringify(t);
  for (const bad of ['Braces', 'Requirements', 'ravi@', 'secret-token', 'deploy', 'boss@acme', '98765', 'abcdef123456', 'recs', 'slips']) assert.ok(!all.includes(bad), `must not contain ${bad}`);
  assert.ok(all.includes('[contact removed]') && all.includes('[removed]'));
  assert.equal(t.source, 'chief'); assert.equal(t.name, 'Marketing Agent'); assert.equal(t.bp.entities[0].fields[1].opts.length, 2);
  assert.equal(t.bp.convert[0].from, 'lead');
});

test('template: an agent without a records app is saved with bp null; an unnamed or missing one is not', () => {
  const p = C.templateFrom({ name: 'Plain', kind: 'research', d: 'Reads the web', kb: [{ text: 'secret' }], recs: [1] }, 'you');
  assert.equal(p.bp, null); assert.equal(p.kind, 'research'); assert.deepEqual(Object.keys(p).sort(), [...C.KEYS].sort());
  assert.equal(C.templateFrom({ name: 'X', bp: { entities: [] } }, 'you').bp, null, 'an empty app design is dropped');
  assert.equal(C.templateFrom(null, 'you'), null); assert.equal(C.templateFrom({ name: '  ' }, 'you'), null);
  const a = C.instantiate(p, { id: 5 });
  assert.ok(!('bp' in a) && !('db' in a)); assert.equal(a.kind, 'research'); assert.equal(C.summary(p), 'No records app');
});

test('upsert keeps one template per name and keeps its id and use count; find follows the Chief name rules', () => {
  const a = C.templateFrom(live('Marketing Agent'), 'you'); a.uses = 3;
  let cat = C.upsert([], a);
  cat = C.upsert(cat, C.templateFrom({ ...live('marketing  agent'), d: 'newer' }, 'you'));
  assert.equal(cat.length, 1); assert.equal(cat[0].id, a.id); assert.equal(cat[0].uses, 3); assert.equal(cat[0].d, 'newer');
  cat = C.upsert(cat, C.templateFrom(live('Invoice Chaser'), 'you'));
  assert.equal(cat.length, 2);
  assert.equal(C.find(cat, 'marketing').d, 'newer'); // the newest snapshot (and its name) won
  assert.equal(C.find(cat, 'Marketing Agent').d, 'newer');
  assert.equal(C.find(cat, 'please make an invoice chaser for me').name, 'Invoice Chaser');
  assert.equal(C.find(cat, 'hr'), null); assert.equal(C.find(cat, ''), null);
  assert.deepEqual(C.remove(cat, a.id).map((x) => x.name), ['Invoice Chaser']);
});

test('instantiate: a fresh agent with a deep copy of the design, empty knowledge and records, no AI', () => {
  const t = C.templateFrom(live(), 'you');
  const a = C.instantiate(t, { id: 42 });
  assert.equal(a.id, 42); assert.equal(a.catId, t.id); assert.equal(a.custom, true);
  assert.deepEqual(a.kb, []); assert.deepEqual(a.db, {}); assert.equal(a.kbSeeded, false);
  assert.ok(!('recs' in a) && !('slips' in a) && !('token' in a));
  a.bp.entities[0].name = 'Changed'; assert.equal(t.bp.entities[0].name, 'Lead', 'editing the agent must not change the template');
  assert.equal(C.instantiate(t, { id: 1, name: 'Second' }).name, 'Second');
});

test('backfill: existing designed agents get one template each and a catId; running it twice adds nothing', () => {
  const agents = [live('One'), live('Two'), { id: 9, name: 'Plain', kind: 'research', custom: true }, { id: 10, name: 'CRM Agent', kind: 'crm', bp: BP() }, { id: 11, name: 'Draft', custom: true, _new: true, bp: BP() }];
  const r = C.backfill(agents, []);
  assert.equal(r.added, 3); assert.equal(r.catalog.length, 3);
  assert.ok(agents[0].catId && agents[1].catId && agents[2].catId);
  assert.ok(!agents[3].catId, 'built-in agents are not saved'); assert.ok(!agents[4].catId, 'an unfinished draft is not saved');
  assert.equal(C.backfill(agents, r.catalog).added, 0);
});

test('trim: caps entries, size and total; never rejects; drops unused off-team first; cleans foreign keys', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ ...C.templateFrom(live('Agent number ' + i + ' ' + 'z'.repeat(i % 7)), 'you'), at: i + 1 }));
  const used = many[0]; used.uses = 2; // oldest but reused: outranks never-reused ones
  const onTeam = many[1];
  const r = C.trim(many, { onTeam: new Set([onTeam.id]) });
  assert.ok(r.catalog.length <= C.LIMITS.entries);
  assert.ok(JSON.stringify(r.catalog).length <= C.LIMITS.totalBytes);
  assert.ok(r.dropped.length >= 20);
  assert.ok(r.catalog.some((x) => x.id === used.id) && r.catalog.some((x) => x.id === onTeam.id));
  // an oversize template is dropped by itself
  const fat = C.templateFrom(live('Fat'), 'you'); fat.bp.rules = Array.from({ length: 12 }, (_, i) => ({ title: 't' + i, text: 'w'.repeat(800) })); fat.bp.entities = Array.from({ length: 8 }, (_, i) => ({ ...BP().entities[0], key: 'e' + i, fields: Array.from({ length: 20 }, (_, j) => ({ k: 'f' + j, label: 'L'.repeat(50), type: 'text' })) }));
  const rf = C.trim([fat], {}); assert.deepEqual(rf.dropped, ['Fat']); assert.equal(rf.catalog.length, 0);
  // a hand-written entry carrying extra keys comes out as a clean template
  const dirty = { ...C.templateFrom(live('Dirty'), 'you'), kb: [{ text: 'secret' }], db: { a: 1 }, token: 't' };
  const clean = C.trim([dirty, 'junk', null, { nope: 1 }], {}).catalog;
  assert.equal(clean.length, 1); assert.deepEqual(Object.keys(clean[0]).sort(), [...C.KEYS].sort());
  assert.ok(!JSON.stringify(clean).includes('secret'));
});

test('the page script is served as JavaScript, and a saved blob keeps agents while the catalog is trimmed on the server', async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  try {
    const r = await fetch(s.base + '/agent-catalog.js');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /javascript/);
    assert.match(await r.text(), /globalThis\.AgentCatalog|g\.AgentCatalog/);

    const su = await s.api('/api/auth/signup', { email: 'cat@example.com', name: 'Cat', password: 'Cat-pass-2026x', business: { business: 'Cat Co', vertical: 'dental' } });
    assert.equal(su.status, 200); const tok = su.d.token;
    const put = (v) => fetch(s.base + '/api/kv', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify({ k: 'as_data:cat@example.com', v: JSON.stringify(v) }) }).then(async (x) => ({ status: x.status, d: await x.json().catch(() => null) }));
    const get = async () => JSON.parse((await s.api('/api/kv', undefined, tok)).d.items.find((i) => i.k === 'as_data:cat@example.com').v);

    const big = Array.from({ length: 60 }, (_, i) => ({ ...C.templateFrom(live('Big ' + i), 'you'), at: i + 1 }));
    big[0] = { ...big[0], kb: [{ text: 'Braces cost 45000' }], db: { x: 1 } }; // a stale client sending extra keys
    const agents = [{ id: 1, name: 'Big 59', kind: 'app', catId: big[59].id, recs: [{ name: 'keep me' }] }];
    const p = await put({ agents, catalog: big });
    assert.equal(p.status, 200);
    const d = await get();
    assert.ok(d.catalog.length <= C.LIMITS.entries, 'catalog trimmed to ' + d.catalog.length);
    assert.ok(JSON.stringify(d.catalog).length <= C.LIMITS.totalBytes);
    assert.ok(!JSON.stringify(d.catalog).includes('Braces'), 'extra keys are stripped by the server');
    assert.ok(d.catalog.some((x) => x.id === big[59].id), 'the template a live agent uses survives');
    assert.deepEqual(d.agents, agents, 'agents in the same blob are untouched');

    // a blob without a catalog key stays without one (older clients are not given an empty one)
    const q = await put({ agents, rev: d.rev });
    assert.equal(q.status, 200); assert.ok(!('catalog' in (await get())));
  } finally { await s.stop(); }
});
