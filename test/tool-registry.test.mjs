// TOOL-0: Chief's tool list is a contract. This golden test pins the exact list (names, order, descriptions, schemas) the
// model sees in each kind of run, so moving tools into lib/tools/* (the registry) can never change what the model is told.
// Regenerate on purpose with UPDATE_GOLDEN=1 node --test test/tool-registry.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-reg-'));
const { runAgent } = await import('../lib/orchestrator.js');
const { createRegistry, RISKS, RISK_OF } = await import('../lib/tools/registry.js');

const GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tool-list.golden.json');
const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const secret = async () => 'reg-secret';
const CONFIGS = {
  'chief chat': { },
  'chief routine': { mode: 'routine' },
  'chief chat with website tool': { siteTools: true },
  'custom agent chat': { agent: { id: 1, name: 'Desk', kind: 'custom', tools: [] } },
  'research agent (browser)': { agent: { id: 2, name: 'Research Agent', kind: 'research', tools: [] } },
  'agent with sandbox + publish tools': { agent: { id: 3, name: 'Builder', kind: 'custom', tools: ['sandbox', 'publish'] }, env: { GITHUB_TOKEN: 'ghp_testtesttest' } },
  'chief with a mailbox': { env: { GMAIL_USER: 'a@example.com', GMAIL_APP_PASSWORD: 'x' } },
  'chief with a saved skill': { skill: true },
  'chief, web search off': { env: { WEB_SEARCH: 'off' } },
  'chief with the business set up': { clinic: true },
  'custom agent with the business set up': { clinic: true, agent: { id: 1, name: 'Desk', kind: 'custom', tools: [] } },
};
async function toolsFor(cfg) {
  const saved = {}; for (const [k, v] of Object.entries(cfg.env || {})) { saved[k] = process.env[k]; process.env[k] = v; }
  try {
    const st = memStore(), email = 'reg@example.com';
    if (cfg.clinic) st.m.set('as_clinic:' + email, JSON.stringify({ role: 'dental', biz: 'Smile Clinic' }));
    if (cfg.skill) st.m.set('as_skills:' + email, JSON.stringify([{ id: 'sk1', name: 'Parking info', description: 'Where to park', body: 'Free behind the clinic.', aid: null, at: 1 }]));
    const data = { agents: cfg.agent ? [cfg.agent] : [] };
    const r = await runAgent({ st, email, userName: 'Phani', data, agent: cfg.agent || null, message: '[[mock:echo_tools]]', history: [], tz: 'Asia/Kolkata', mode: cfg.mode || 'chat', secret, wpSearch: async () => [], wpChunks: () => [], siteTools: !!cfg.siteTools });
    // the only words that depend on the machine: lib/factory.js says whether bwrap is installed there (GitHub has it, most laptops do not)
    return JSON.parse(r.answer.replace('project folder (sandboxed, no network)', 'project folder (every command waits for approval)'));
  } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test('the tool list the model sees is exactly the golden list, in every kind of run', async () => {
  const now = {}; for (const [name, cfg] of Object.entries(CONFIGS)) now[name] = await toolsFor(cfg);
  if (process.env.UPDATE_GOLDEN === '1') { fs.writeFileSync(GOLDEN, JSON.stringify(now, null, 1)); return; }
  const gold = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  for (const name of Object.keys(CONFIGS)) {
    assert.deepEqual(now[name].map((t) => t.name), gold[name].map((t) => t.name), name + ': same tools in the same order');
    assert.deepEqual(now[name], gold[name], name + ': same descriptions and schemas');
  }
});

test('every tool the model can see has a risk, and anything that can send or post is marked outbound', async () => {
  const seen = new Set();
  for (const cfg of Object.values(CONFIGS)) for (const t of await toolsFor(cfg)) seen.add(t.name);
  const unclassified = [...seen].filter((n) => !RISK_OF[n]);
  assert.deepEqual(unclassified, [], 'classify these tools in lib/tools/registry.js RISK_OF: ' + unclassified.join(', '));
  for (const n of ['send_email', 'propose_action', 'publish_social_post', 'outreach_start', 'inbox_draft_reply', 'app_run_tools', 'build_site', 'browser_comment']) assert.equal(RISK_OF[n], 'outbound', n);
  for (const n of ['search_my_data', 'web_search', 'inbox_list', 'recent_activity']) assert.equal(RISK_OF[n], 'read', n);
  for (const r of Object.values(RISK_OF)) assert.ok(RISKS.includes(r), r);
});

test('registry: keeps order, first registration wins, runs tools that carry run(), hides internals from the model', async () => {
  const reg = createRegistry();
  reg.add({ name: 'a', description: 'A', schema: { type: 'object', properties: {} }, risk: 'read', run: async (i) => 'a:' + i.x });
  reg.add({ name: 'b', description: 'B', schema: { type: 'object', properties: {} } });   // no run, not in RISK_OF
  reg.add({ name: 'a', description: 'again', schema: {} });                                // ignored
  reg.add({ name: 'send_email', description: 'S', schema: {} });                           // risk comes from the table
  assert.deepEqual(reg.names(), ['a', 'b', 'send_email']);
  assert.equal(reg.risk('a'), 'read'); assert.equal(reg.risk('b'), 'unclassified'); assert.equal(reg.risk('send_email'), 'outbound');
  assert.equal(await reg.run('a', { x: 1 }), 'a:1');
  assert.equal(await reg.run('b', {}), 'Unknown tool.'); assert.equal(await reg.run('zzz', {}), 'Unknown tool.');
  assert.deepEqual(Object.keys(reg.tools()[0]), ['name', 'description', 'schema']);
  assert.throws(() => reg.add({}), /needs a name/);
});

test('the memory tools moved to lib/tools/memory.js still work through the registry', async () => {
  const st = memStore(), email = 'mem@example.com';
  const D = (t, i) => `[[mock:${t} ${JSON.stringify(i)}]]`;
  const r = await runAgent({ st, email, userName: 'P', data: { agents: [] }, agent: null, message: D('remember', { fact: 'Prefers WhatsApp' }) + D('create_routine', { title: 'Morning', instruction: 'Summarise leads', first_run: new Date(Date.now() + 3600e3).toISOString() }) + D('list_routines', {}), history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [] });
  assert.ok(r.steps.some((s) => s.k === 'mem') && r.steps.some((s) => s.k === 'routine'));
  assert.equal(JSON.parse(st.m.get('as_rt:' + email)).length, 1);
});
