// SKILL-5a: the /app page gets a Skills tab (built-in skills, and the ones you or Chief made: read, turn off, delete).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, ROOT } from './helpers.mjs';

const MOCK = { RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on' };
const PW = 'Tr1ckyHorse#Blue92';
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }

async function account(s, mail, role = true) {
  const post = async (p, b, t) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) })).json();
  const tok = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
  if (role) { await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, tok); await post('/api/clinic/role', { role: 'dental' }, tok); }
  return { tok, post: (p, b) => post(p, b, tok), get: async (p) => (await fetch(s.base + p, { headers: { authorization: 'Bearer ' + tok } })).json() };
}

test('skillbook API for the /app page: list, toggle, delete; refusals; one account never sees another\'s skills', async () => {
  const s = await startServer(MOCK);
  try {
    const A = await account(s, 'tab-a@example.com'), B = await account(s, 'tab-b@example.com', false);
    assert.equal((await fetch(s.base + '/api/agents/skillbook')).status, 401, 'needs sign-in');
    let book = (await A.get('/api/agents/skillbook')).skillbook;
    assert.equal(book.builtin.length, 8); assert.deepEqual(book.mine, []); assert.ok(book.builtin.find((k) => k.id === 'insights').recipe >= 2);
    assert.deepEqual((await B.get('/api/agents/skillbook')).skillbook.builtin, [], 'no business yet: no built-in skills');
    await A.post('/api/clinic/chat', { message: '[[mock:save_skill {"name":"Tone of voice","description":"How I write","instructions":"Write short warm messages. Use first names. End with the clinic name."}]]' });
    const pend = (await A.get('/api/agents/approvals?status=pending')).items.find((a) => a.kind === 'skill');
    assert.ok(pend); await A.post('/api/clinic/decide', { id: pend.id, decision: 'approve' });
    book = (await A.get('/api/agents/skillbook')).skillbook; const k = book.mine[0];
    assert.equal(k.name, 'Tone of voice'); assert.equal(k.source, 'chief'); assert.match(k.body, /first names/);
    assert.deepEqual((await B.get('/api/agents/skillbook')).skillbook.mine, []);
    assert.match((await B.post('/api/agents/skillbook/toggle', { id: k.id, off: true })).message, /not on file/);
    assert.match((await B.post('/api/agents/skillbook/delete', { id: k.id })).message, /not on file/);
    assert.equal((await A.post('/api/agents/skillbook/toggle', { id: k.id, off: true })).skillbook.mine[0].off, true);
    assert.equal((await A.post('/api/agents/skillbook/toggle', { id: k.id, off: false })).skillbook.mine[0].off, false);
    assert.deepEqual((await A.post('/api/agents/skillbook/delete', { id: k.id })).skillbook.mine, []);
    assert.match((await A.post('/api/agents/skillbook/delete', { id: k.id })).message, /not on file/);
  } finally { await s.stop(); }
});

test('the /app page has the Skills tab wired (tab list, sidebar, loader, buttons)', () => {
  const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const n of ["['Playbooks','box'],['Skills','spark'],", "'Front desk','Agency','Skills'];", "tab==='Skills'", 'function skillsTabHtml()', "SYNC.api('/api/agents/skillbook')", "act==='skTog'", "act==='skDel'", 'data-act="skTog"', 'data-act="skDel"']) assert.ok(h.includes(n), n);
});

test('SKILL-5a in a real browser: the Skills tab lists built-in skills and the ones Chief made; turn off and back on', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer(MOCK);
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const mail = 'tab-ui@example.com', A = await account(s, mail);
    await A.post('/api/clinic/chat', { message: '[[mock:save_skill {"name":"Tone of voice","description":"How I write","instructions":"Write short warm messages. Use first names. End with the clinic name."}]]' });
    const pend = (await A.get('/api/agents/approvals?status=pending')).items.find((a) => a.kind === 'skill'); await A.post('/api/clinic/decide', { id: pend.id, decision: 'approve' });
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('as_tok', tok); localStorage.setItem('as_session', m); localStorage.setItem('aaas_tour:' + m, 'done'); } catch (e) { /* ignore */ } }, [A.tok, mail]);
    const page = await ctx.newPage();
    await page.goto(s.base + '/app');
    await page.waitForFunction(() => typeof renderTab === 'function' && typeof user !== 'undefined' && user && user.email, null, { timeout: 10000 });
    await page.evaluate(() => { tab = 'Skills'; renderStatic(); renderTab(); }); // the page's own tab switch (its header is hidden in this layout)
    await page.locator('#otherView h2', { hasText: 'Skills' }).waitFor();
    await page.locator('#otherView li', { hasText: 'Tone of voice' }).waitFor({ timeout: 8000 });
    const txt = await page.locator('#otherView').innerText();
    assert.match(txt, /Front desk/); assert.match(txt, /Made by Chief/); assert.match(txt, /Built in/);
    await page.evaluate(() => { const o = document.getElementById('onboard'); if (o) o.remove(); }); // the first-run business form is not what this test is about
    await page.locator('#otherView button[data-act=skTog]').click();
    await page.locator('#otherView button[data-act=skTog]', { hasText: 'Turn on' }).waitFor({ timeout: 6000 });
    await page.locator('#otherView button[data-act=skTog]').click();
    await page.locator('#otherView button[data-act=skTog]', { hasText: 'Turn off' }).waitFor({ timeout: 6000 });
  } finally { await browser.close(); await s.stop(); }
});

test('SKILL-5b: the /app page calls agents "Data apps" (ids unchanged) and tells Chief to teach a task as a skill, not an agent', () => {
  const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(h.includes("const TAB_LABEL={'Agents':'Data apps','Agent catalog':'Data app catalog'}"));
  assert.equal((h.match(/<span>\$\{tl\(t\)\}<\/span>/g) || []).length, 2, 'sidebar and account menu use the label');
  assert.ok(h.includes('<h2>Data apps</h2>') && h.includes('New data app') && h.includes('<h2>Data app catalog</h2>'));
  assert.ok(!h.includes('<h2>Agents</h2>') && !h.includes(' New agent</button>'));
  const i = h.indexOf('To teach Chief HOW to do a repeatable task');
  assert.ok(i > 0 && i < h.indexOf('BEFORE creating an agent') && h.includes('save a skill with the save_skill tool'), 'skill guidance comes before the create-agent rules');
  assert.ok(h.includes("<<DO: Chief.create_agent"), 'records apps can still be created');
  assert.ok(h.includes("['Agents','bot'],['Agent catalog','list']"), 'internal tab ids are unchanged');
});
