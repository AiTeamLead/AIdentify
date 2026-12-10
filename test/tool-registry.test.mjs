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
};
async function toolsFor(cfg) {
  const saved = {}; for (const [k, v] of Object.entries(cfg.env || {})) { saved[k] = process.env[k]; process.env[k] = v; }
  try {
    const st = memStore(), email = 'reg@example.com';
    if (cfg.skill) st.m.set('as_skills:' + email, JSON.stringify([{ id: 'sk1', name: 'Parking info', description: 'Where to park', body: 'Free behind the clinic.', aid: null, at: 1 }]));
    const data = { agents: cfg.agent ? [cfg.agent] : [] };
    const r = await runAgent({ st, email, userName: 'Phani', data, agent: cfg.agent || null, message: '[[mock:echo_tools]]', history: [], tz: 'Asia/Kolkata', mode: cfg.mode || 'chat', secret, wpSearch: async () => [], wpChunks: () => [], siteTools: !!cfg.siteTools });
    return JSON.parse(r.answer);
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
