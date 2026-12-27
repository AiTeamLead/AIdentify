// SKILL-4: the six jobs of the owner app (front, recall, reviews, social, insights, billing) are built-in skills with the
// same ids; the team cards, the pause switch and the Skills page all read the same thing. One Chief, many skills.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers.mjs';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-skb-'));
delete process.env.SKILLS_DIR;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { builtinSkills, allSkills, MAX_BODY } = await import('../lib/skills.js');
const { AGENT_KEYS } = await import('../lib/clinic-packs.js');
const { RISK_OF } = await import('../lib/tools/registry.js');
const { runAgent } = await import('../lib/orchestrator.js');

const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const secret = async () => 'skb-secret';
const withBusiness = (st, email, paused = {}) => st.m.set('as_clinic:' + email, JSON.stringify({ role: 'dental', biz: 'Smile Clinic', paused }));

test('the built-in skills are the six old agent keys plus Website (SITE-2) and only name tools that exist', () => {
  const b = builtinSkills(path.join(ROOT, 'skills'));
  assert.deepEqual(b.map((k) => k.id).sort(), [...AGENT_KEYS, 'website'].sort());
  for (const k of b) {
    assert.equal(k.source, 'builtin'); assert.equal(k.needs, 'business'); assert.ok(k.description.length > 10, k.id);
    assert.ok(k.body.length > 200 && k.body.length < MAX_BODY, k.id + ' body size');
    assert.ok(k.tools.length >= 2, k.id + ' lists its tools');
    for (const t of k.tools) assert.ok(RISK_OF[t], `${k.id} names a tool that does not exist: ${t}`);
    for (const t of k.body.match(/`([a-z_]{4,})`/g) || []) { const n = t.slice(1, -1); if (n.includes('_')) assert.ok(RISK_OF[n] || ['list_enquiries', 'set_enquiry_status', 'list_appointments', 'set_appointment_status', 'mark_lost', 'opt_out', 'update_person', 'contact_channel', 'contact_value'].includes(n), `${k.id} mentions unknown ${n}`); }
  }
  assert.deepEqual(b.find((k) => k.id === 'front').refs, [{ name: 'enquiry-checklist.md' }]); assert.deepEqual(b.find((k) => k.id === 'social').refs, [{ name: 'post-checklist.md' }]);
});

test('an account without a business has no built-ins; with one it has seven; a paused one is hidden from Chief but still listed', async () => {
  const st = memStore();
  assert.deepEqual(await allSkills(st, 'x@example.com'), []);
  withBusiness(st, 'x@example.com');
  assert.equal((await allSkills(st, 'x@example.com')).length, 7);
  withBusiness(st, 'x@example.com', { front: true });
  assert.equal((await allSkills(st, 'x@example.com')).some((k) => k.id === 'front'), false);
  const all = await allSkills(st, 'x@example.com', undefined, { all: true });
  assert.equal(all.length, 7); assert.equal(all.find((k) => k.id === 'front').off, true);
  st.m.set('as_skills:x@example.com', JSON.stringify([{ id: 'sk1', name: 'Mine', description: 'd', body: 'b'.repeat(30), disabled: true }]));
  assert.equal((await allSkills(st, 'x@example.com')).some((k) => k.name === 'Mine'), false); assert.equal((await allSkills(st, 'x@example.com', undefined, { all: true })).find((k) => k.name === 'Mine').off, true);
});

test('Chief lists the skills in its prompt (no bodies), loads one on demand and can open a reference file', async () => {
  const st = memStore(), email = 'c@example.com'; withBusiness(st, email);
  const run = (message) => runAgent({ st, email, userName: 'P', data: { agents: [] }, agent: null, message, history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [] });
  const sys = (await run('[[mock:echo_system]]')).answer;
  assert.match(sys, /Front desk — Handle new enquiries/); assert.match(sys, /Billing and invoices — /); assert.doesNotMatch(sys, /Before you answer anyone, read the whole conversation/);
  const tools = JSON.parse((await run('[[mock:echo_tools]]')).answer).map((t) => t.name);
  assert.ok(tools.includes('use_skill') && tools.includes('read_skill_file'));
  const used = await run('[[mock:use_skill {"name":"front"}]]'); assert.ok(used.steps.some((s) => /Used skill: Front desk/.test(s.t)));
  const ref = await run('[[mock:read_skill_file {"skill":"front","file":"enquiry-checklist.md"}]]'); assert.ok(ref.steps.some((s) => /Read enquiry-checklist\.md from skill Front desk/.test(s.t)));
});

test('owner app: the Skills page data, pause = skill off, Chief-made skills can be turned off and deleted', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CLINIC_DEMO_PLATFORM_KEY: '1' });
  try {
    const tok = (await s.api('/api/clinic/demo', {})).d.token, api = (p, b) => s.api(p, b, tok);
    const d = (await api('/api/clinic/role', { role: 'dental' })).d;
    assert.deepEqual(d.skillbook.builtin.map((k) => k.id).sort(), [...AGENT_KEYS, 'website'].sort());
    assert.deepEqual(d.skillbook.mine, []);
    assert.ok(d.agents.every((a) => d.skillbook.builtin.some((k) => k.id === a.key)), 'every team card is a skill');
    const p = (await api('/api/clinic/agent', { key: 'front', paused: true })).d; assert.equal(p.paused, true);
    const st1 = (await api('/api/clinic/skills', { name: 'Tone line', text: 'Always sign off as Team Smile Clinic.' })).d;
    assert.equal(st1.skillbook.builtin.find((k) => k.id === 'front').off, true, 'pausing the card switches the skill off');
    assert.ok(st1.skills.length === 1, 'standing instructions are untouched');
    const sys = (await api('/api/clinic/chat', { message: '[[mock:echo_system]]' })).d;
    assert.doesNotMatch(JSON.stringify(sys), /Front desk — Handle new enquiries/); assert.match(JSON.stringify(sys), /Follow-up — /);
    // a skill Chief proposes, the owner approves in Approvals, then switches off and deletes
    await api('/api/clinic/chat', { message: '[[mock:save_skill {"name":"Warm follow-ups","description":"How I like follow-ups","instructions":"1. Greet by first name.\\n2. One friendly line about their last visit.\\n3. Offer one easy next step."}]]' });
    const pend = (await s.api('/api/agents/approvals?status=pending', undefined, tok)).d.items.find((a) => a.kind === 'skill');
    assert.ok(pend, 'the proposal is in Approvals'); assert.equal((await api('/api/clinic/skillbook/toggle', { id: 'nope', off: true })).status, 404);
    assert.equal((await api('/api/clinic/decide', { id: pend.id, decision: 'approve' })).d.approval.status, 'done');
    let book = (await api('/api/clinic/role', { role: 'dental' })).d.skillbook;
    const mine = book.mine[0]; assert.equal(mine.name, 'Warm follow-ups'); assert.equal(mine.source, 'chief'); assert.match(mine.body, /Greet by first name/); assert.equal(mine.off, false);
    book = (await api('/api/clinic/skillbook/toggle', { id: mine.id, off: true })).d.skillbook; assert.equal(book.mine[0].off, true);
    book = (await api('/api/clinic/skillbook/toggle', { id: mine.id, off: false })).d.skillbook; assert.equal(book.mine[0].off, false);
    book = (await api('/api/clinic/skillbook/delete', { id: mine.id })).d.skillbook; assert.deepEqual(book.mine, []);
    assert.equal((await api('/api/clinic/skillbook/delete', { id: mine.id })).status, 404);
  } finally { await s.stop(); }
});

test('the owner page: skill cards and tabs are wired, wording says skills', () => {
  const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');
  for (const needle of ['function skillCards()', 'function standingPage()', "data-act=\"sk-toggle\"", "data-act=\"sk-del\"", "data-act=\"sk-tab\"", "'/api/clinic/skillbook/toggle'", 'Standing instructions', 'Pause skill', 'skills ready']) assert.ok(html.includes(needle), needle);
  for (const old of ['Pause agent', 'Resume agent', 'agents ready', 'runs all your agents', 'hands the job to the right agent']) assert.ok(!html.includes(old), 'old wording left: ' + old);
});

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
test('SKILL-4 in a real browser: the Skills page shows the seven skills, Pause switches one off, the tabs switch', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'skillpage@example.com', PW = 'Tr1ckyHorse#Blue92';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, A);
    await post('/api/clinic/role', { role: 'dental' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    await ctx.addInitScript((m) => { try { localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('aaas_bot_mode:' + m, '0'); } catch (e) { /* ignore */ } }, mail);
    const page = await ctx.newPage();
    await page.goto(s.base + '/clinic'); await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]');
    await page.locator('#botFrame:not([hidden])').waitFor({ timeout: 8000 }); await page.locator('.bot-sw').click(); await page.locator('.main').waitFor();
    const skip = page.locator('[data-act=ch-skip]'); await skip.waitFor({ timeout: 4000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.click('button[data-act=go][data-screen=skills]');
    await page.locator('.main h1', { hasText: 'Skills' }).waitFor();
    assert.equal(await page.locator('.main article.draft').count(), 7, 'seven built-in skills');
    assert.match(await page.locator('.main').innerText(), /Built into your team/);
    await page.locator('button[data-act=pause][data-key=social]').click();
    await page.locator('button[data-act=pause][data-key=social]', { hasText: 'Resume' }).waitFor({ timeout: 6000 });
    assert.match(await page.locator('.main').innerText(), /Paused/);
    await page.click('button[data-act=sk-tab][data-tab=standing]');
    await page.locator('form[data-act=skill-add]').waitFor();
    assert.match(await page.locator('.main').innerText(), /Add a standing instruction/);
    await page.click('button[data-act=sk-tab][data-tab=skills]');
    await page.locator('.main', { hasText: 'Yours and made by Chief' }).waitFor();
    await page.click('button[data-act=go][data-screen=social]');
    assert.match(await page.locator('.main').innerText(), /This skill is paused/);
    assert.match(await page.locator('.main').innerText(), /Resume skill/);
  } finally { await browser.close(); await s.stop(); }
});
