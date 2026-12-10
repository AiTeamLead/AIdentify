// SKILL-6: a skill can carry a fixed recipe (a short list of tool steps). run_skill runs it through the same tool
// dispatcher as everything else, so every step keeps its own rules: sending still waits for approval.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-rcp-'));
const { runAgent, decideApproval } = await import('../lib/orchestrator.js');
const { checkSkillDraft, fillRecipeInput, builtinSkills } = await import('../lib/skills.js');

const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const secret = async () => 'rcp-secret', email = 'rcp@example.com';
const D = (t, i) => `[[mock:${t} ${JSON.stringify(i)}]]`;
const run = (st, message, extra = {}) => runAgent({ st, email, userName: 'P', data: { agents: [] }, agent: null, message, history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [], ...extra });
const putSkill = (st, k) => st.m.set('as_skills:' + email, JSON.stringify([{ id: 'sk1', description: 'd', body: 'Steps. '.repeat(10), aid: null, at: 1, version: '1', source: 'chief', ...k }]));
const appr = (st) => JSON.parse(st.m.get('as_appr:' + email) || '[]');
const mem = (st) => Object.values(JSON.parse(st.m.get('as_mem:' + email) || '{}')).flat().map((m) => m.text);
const known = ['remember', 'web_search', 'propose_action', 'read_dashboard'];

test('placeholders are filled from vars, nested, and missing ones are reported', () => {
  const r = fillRecipeInput({ fact: 'Likes {{drink}}', list: ['{{a}}', 'x'], deep: { n: '{{ b }}' }, num: 3 }, { drink: 'chai', a: 'A', b: 'B' });
  assert.deepEqual(r.input, { fact: 'Likes chai', list: ['A', 'x'], deep: { n: 'B' }, num: 3 }); assert.deepEqual(r.missing, []);
  assert.deepEqual(fillRecipeInput({ q: '{{who}} and {{when}}' }, { who: 'Ravi' }).missing, ['when']);
});

test('validation: recipe tools must exist, cannot be ask_user / save_skill / run_skill, no secrets, at most 12 steps; its tools join the skill\'s tools', () => {
  const v = (recipe, tools = []) => checkSkillDraft({ name: 'Recipe skill', instructions: 'Run the steps and report what happened.', tools, recipe }, { knownTools: [...known, 'ask_user', 'save_skill', 'run_skill'] });
  const ok = v([{ tool: 'remember', input: { fact: '{{f}}' } }], ['web_search']);
  assert.equal(ok.ok, true); assert.deepEqual(ok.extras.tools.sort(), ['remember', 'web_search']); assert.equal(ok.extras.recipe.length, 1);
  for (const t of ['ask_user', 'save_skill', 'run_skill']) assert.match(v([{ tool: t }]).error, /cannot use/);
  assert.match(v([{ tool: 'nope' }]).error, /does not exist/);
  assert.match(v([{ tool: 'remember', input: { fact: 'key sk-ant-abcdef123456789' } }]).error, /key or a password/);
  assert.match(v(Array.from({ length: 13 }, () => ({ tool: 'remember' }))).error, /at most 12/);
  assert.match(v([{ tool: 'remember', input: { fact: 'x'.repeat(2100) } }]).error, /too long/);
});

test('run_skill runs the steps in order with filled placeholders; skills without a recipe do not add the tool', async () => {
  const st = memStore();
  putSkill(st, { name: 'Note it', tools: ['remember'], recipe: [{ tool: 'remember', input: { fact: 'Prefers {{channel}}' } }, { tool: 'remember', input: { fact: 'Name is {{name}}' } }] });
  const tools = JSON.parse((await run(st, '[[mock:echo_tools]]')).answer).map((t) => t.name);
  assert.ok(tools.includes('run_skill'));
  const r = await run(st, D('run_skill', { skill: 'Note it', vars: { channel: 'WhatsApp', name: 'Ravi' } }));
  assert.deepEqual(mem(st), ['Prefers WhatsApp', 'Name is Ravi']);
  assert.ok(r.steps.some((s) => /Ran skill recipe: Note it \(2 steps\)/.test(s.t)));
  const st2 = memStore(); putSkill(st2, { name: 'Plain', tools: [] });
  assert.ok(!JSON.parse((await run(st2, '[[mock:echo_tools]]')).answer).some((t) => t.name === 'run_skill'));
});

test('nothing runs if any step is wrong: missing value, tool not listed, tool not available here, banned tool', async () => {
  const cases = [
    [{ name: 'A', tools: ['remember'], recipe: [{ tool: 'remember', input: { fact: 'x {{missing}}' } }] }, /Missing values: missing/],
    [{ name: 'A', tools: ['web_search'], recipe: [{ tool: 'remember', input: { fact: 'ok' } }] }, /does not list in its tools/],
    [{ name: 'A', tools: ['read_dashboard'], recipe: [{ tool: 'remember', input: { fact: 'first' } }, { tool: 'read_dashboard' }] }, /not available in this chat/],
    [{ name: 'A', tools: ['ask_user'], recipe: [{ tool: 'ask_user', input: { question: 'Q?' } }] }, /cannot use ask_user/],
  ];
  for (const [k, re] of cases) {
    const st = memStore(); putSkill(st, k);
    const r = await run(st, D('run_skill', { skill: 'A', vars: {} }));
    assert.ok(r.steps.every((s) => !/Ran skill recipe/.test(s.t)), String(re));
    assert.deepEqual(mem(st), [], 'no step ran: ' + re);
  }
  // the message the model sees is the explanation (call the tool directly to read it)
  const { skillTools } = await import('../lib/tools/skills.js');
  const mk = (k) => skillTools({ st: memStore(), email, agent: null, steps: [], skillList: [{ id: 's', source: 'owner', refs: [], ...k }], approvals: [], hasTool: (n) => n !== 'read_dashboard', runTool: async () => 'ran' }).find((t) => t.name === 'run_skill');
  assert.match(await mk({ name: 'A', tools: ['remember'], recipe: [{ tool: 'remember', input: { fact: 'x {{m}}' } }] }).run({ skill: 'A' }), /Missing values: m\. Ask the user/);
  assert.match(await mk({ name: 'A', tools: ['read_dashboard'], recipe: [{ tool: 'read_dashboard' }] }).run({ skill: 'A' }), /not available in this chat.*Nothing was run/);
  assert.match(await mk({ name: 'A', tools: [], recipe: [{ tool: 'remember' }] }).run({ skill: 'A' }), /does not list in its tools/);
});

test('a recipe cannot skip approval: an outbound step still queues an approval and nothing is done', async () => {
  const st = memStore();
  putSkill(st, { name: 'Draft a call', tools: ['propose_action'], recipe: [{ tool: 'propose_action', input: { app: 'draft', summary: 'Call {{who}}', request: 'Call {{who}} about the quote' } }] });
  const r = await run(st, D('run_skill', { skill: 'Draft a call', vars: { who: 'Ravi' } }));
  const a = appr(st); assert.equal(a.length, 1); assert.equal(a[0].status, 'pending'); assert.equal(a[0].kind, 'draft'); assert.match(a[0].summary, /Call Ravi/);
  assert.ok(r.approvals.some((x) => x.id === a[0].id));
  // an owner's "never" rule blocks the step too
  st.m.set('as_rules:' + email, JSON.stringify([{ id: 'r1', action: 'call Ravi', decision: 'never', at: 1 }]));
  const r2 = await run(st, D('run_skill', { skill: 'Draft a call', vars: { who: 'Ravi' } }));
  assert.equal(appr(st).length, 1, 'no second approval: the rule said never'); assert.ok(r2.steps.some((s) => /Blocked by your rule/.test(s.t)));
  assert.equal((await decideApproval({ st, email, id: a[0].id, approve: false, secret })).approval.status, 'declined');
});

test('built-in recipes: Weekly insights reads the dashboard and the week\'s activity in one call; every recipe tool is on the skill\'s own list', async () => {
  for (const k of builtinSkills()) for (const s of k.recipe) assert.ok(k.tools.includes(s.tool), `${k.id}: ${s.tool}`);
  const st = memStore(); st.m.set('as_clinic:' + email, JSON.stringify({ role: 'dental', biz: 'Smile Clinic' }));
  const r = await run(st, D('run_skill', { skill: 'insights' }));
  const kinds = r.steps.map((s) => s.t);
  assert.ok(kinds.some((t) => /Ran skill recipe: Weekly insights \(2 steps\)/.test(t)) && kinds.some((t) => /Read the dashboard/.test(t)) && kinds.some((t) => /recent customer activity/.test(t)), JSON.stringify(kinds));
});

test('a Chief-proposed skill with a recipe is validated, waits for approval, then runs', async () => {
  const st = memStore();
  await run(st, D('save_skill', { name: 'Remember prefs', description: 'Save a preference', instructions: 'Save what the user prefers so it is remembered next time.', recipe: [{ tool: 'remember', input: { fact: 'Prefers {{channel}}' } }] }));
  const a = appr(st).find((x) => x.kind === 'skill'); assert.ok(a, 'queued'); assert.deepEqual(a.skill.extras.tools, ['remember']);
  await decideApproval({ st, email, id: a.id, approve: true, secret });
  await run(st, D('run_skill', { skill: 'Remember prefs', vars: { channel: 'email' } }));
  assert.deepEqual(mem(st), ['Prefers email']);
  await run(st, D('save_skill', { name: 'Bad', instructions: 'This one tries to ask the user things.', recipe: [{ tool: 'ask_user', input: { question: 'x' } }] }));
  assert.equal(appr(st).filter((x) => x.kind === 'skill' && x.status === 'pending').length, 0);
});
