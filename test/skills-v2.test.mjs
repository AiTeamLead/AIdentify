// SKILL-1: skills v2. Built-in skills live in skills/<id>/SKILL.md (+ references/); account skills keep working;
// the prompt only carries "name — description" and the body/reference files load on demand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-sk-'));
const SK = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-skdir-'));
process.env.SKILLS_DIR = SK;
const { runAgent } = await import('../lib/orchestrator.js');
const { parseSkillMd, builtinSkills, allSkills, findSkill, readSkillFile, cleanExtras } = await import('../lib/skills.js');
const { saveSkill, listSkills } = await import('../lib/rules.js');
const { skillTools } = await import('../lib/tools/skills.js');

const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const secret = async () => 'sk-secret';
const D = (t, i) => `[[mock:${t} ${JSON.stringify(i)}]]`;
const mk = (id, md, refs = {}) => { fs.mkdirSync(path.join(SK, id, 'references'), { recursive: true }); fs.writeFileSync(path.join(SK, id, 'SKILL.md'), md); for (const [n, t] of Object.entries(refs)) fs.writeFileSync(path.join(SK, id, 'references', n), t); };
const run = (st, email, message) => runAgent({ st, email, userName: 'P', data: { agents: [] }, agent: null, message, history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [] });

mk('front-desk', '---\nname: Front desk\ndescription: Answer enquiries and book appointments\ntools: inbox_list, inbox_thread, bogus tool!\n---\n# Steps\n1. Read the enquiry.\n2. Reply.\n', { 'tone.md': 'Warm and short.', 'x.txt': 'ignored' });
mk('empty', '---\nname: Empty\n---\n');   // no body: skipped

test('SKILL.md: header + instructions are parsed, CRLF and a missing header are fine', () => {
  const a = parseSkillMd('---\r\nname: A\r\ndescription: d: with colon\r\n---\r\nBody here');
  assert.deepEqual(a.meta, { name: 'A', description: 'd: with colon' }); assert.equal(a.body, 'Body here');
  assert.deepEqual(parseSkillMd('just text'), { meta: {}, body: 'just text' });
});

test('built-in skills load from the folder: tools are cleaned, references listed (md only), empty skills skipped', () => {
  const b = builtinSkills();
  assert.deepEqual(b.map((k) => k.id), ['front-desk']);
  const k = b[0];
  assert.equal(k.name, 'Front desk'); assert.equal(k.source, 'builtin'); assert.deepEqual(k.tools, ['inbox_list', 'inbox_thread']);
  assert.deepEqual(k.refs, [{ name: 'tone.md' }]); assert.match(k.body, /Read the enquiry/);
});

test('account skills still work, get v2 defaults, and a built-in is not shadowed by the same name', async () => {
  const st = memStore(), email = 'a@example.com';
  await saveSkill(st, email, { name: 'Parking info', description: 'Where to park', body: 'Free behind the clinic.' });
  await saveSkill(st, email, { name: 'front desk', description: 'mine', body: 'x' });
  const all = await allSkills(st, email);
  assert.deepEqual(all.map((k) => k.name), ['Front desk', 'Parking info']);
  const mine = all.find((k) => k.name === 'Parking info');
  assert.equal(mine.source, 'owner'); assert.deepEqual(mine.tools, []); assert.equal(mine.version, '1');
  assert.equal(findSkill(all, 'front-desk').name, 'Front desk'); assert.equal(findSkill(all, 'PARKING INFO').id, mine.id); assert.equal(findSkill(all, 'nope'), null);
});

test('extras are validated and stored on an account skill; reference files read back', async () => {
  const st = memStore(), email = 'b@example.com';
  const extras = cleanExtras({ tools: 'web_search, bad name', refs: [{ name: 'prices.md', text: 'A 100' }, { name: '../evil.md', text: 'x' }, { name: '.hidden', text: 'x' }, { name: 'empty.md', text: '  ' }], source: 'chief', version: '3', recipe: [{ tool: 'web_search', input: { query: 'x' } }, { tool: 'no good' }] });
  assert.deepEqual(extras.tools, ['web_search']); assert.deepEqual(extras.refs, [{ name: 'prices.md', text: 'A 100' }]); assert.equal(extras.source, 'chief'); assert.equal(extras.recipe.length, 1);
  const k = await saveSkill(st, email, { name: 'Price quotes', description: 'Quote', body: 'Use prices.md', extras });
  assert.equal((await listSkills(st, email))[0].refs[0].text, 'A 100');
  const all = await allSkills(st, email), s = all.find((x) => x.id === k.id);
  assert.deepEqual(s.refs, [{ name: 'prices.md' }]);  // the list never carries the file text
  assert.equal(await readSkillFile(st, email, s, 'prices.md'), 'A 100');
  assert.equal(await readSkillFile(st, email, s, 'other.md'), null);
});

test('reference files cannot escape the skill folder', async () => {
  const st = memStore(), b = builtinSkills()[0];
  fs.writeFileSync(path.join(SK, 'secret.md'), 'TOP SECRET');
  assert.equal(await readSkillFile(st, 'a', b, 'tone.md'), 'Warm and short.');
  for (const bad of ['../secret.md', '..\\secret.md', '../../SKILL.md', '/etc/passwd', 'a/b.md', '.env', '', 'SKILL.md\0']) assert.equal(await readSkillFile(st, 'a', b, bad), null, bad);
});

test('use_skill returns the body plus the file list; read_skill_file appears only when a skill has files', async () => {
  const st = memStore(), email = 'c@example.com', steps = [];
  const list = await allSkills(st, email);
  const tools = skillTools({ st, email, agent: null, steps, skillList: list });
  assert.deepEqual(tools.map((t) => t.name), ['save_skill', 'use_skill', 'read_skill_file']);
  const use = tools.find((t) => t.name === 'use_skill'), rd = tools.find((t) => t.name === 'read_skill_file');
  const out = await use.run({ name: 'Front desk' });
  assert.match(out, /Read the enquiry/); assert.match(out, /tone\.md/); assert.match(out, /inbox_list, inbox_thread/);
  assert.equal(await rd.run({ skill: 'front-desk', file: 'tone.md' }), 'Warm and short.');
  assert.match(await rd.run({ skill: 'front-desk', file: '../secret.md' }), /No reference file/);
  assert.match(await use.run({ name: 'zzz' }), /No skill named "zzz"\. Saved skills: Front desk/);
  assert.deepEqual(skillTools({ st, email, agent: null, steps, skillList: [] }).map((t) => t.name), ['save_skill']);
});

test('the prompt does not grow with a skill\'s length: only name — description is there, the body loads on demand', async () => {
  const sys = async (body, email) => {
    const st = memStore();
    await saveSkill(st, email, { name: 'Long skill', description: 'A long recipe', body, extras: { refs: [{ name: 'big.md', text: 'R'.repeat(5000) }] } });
    return (await run(st, email, '[[mock:echo_system]]')).answer;
  };
  const short = await sys('SHORTBODY step.', 'p@example.com');
  const long = await sys('LONGBODY ' + 'step. '.repeat(900), 'q@example.com');
  assert.match(short, /Long skill — A long recipe/); assert.match(short, /Front desk — Answer enquiries/);
  assert.doesNotMatch(short, /SHORTBODY/); assert.doesNotMatch(long, /LONGBODY/); assert.doesNotMatch(long, /RRRRRRRR/);
  assert.ok(Math.abs(long.length - short.length) < 10, `prompt grew by ${long.length - short.length} characters`);
});
