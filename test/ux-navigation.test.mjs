// UXR: navigation and approvals in the owner app. What the owner edits is what gets approved, everything waiting is on
// one page, and every page can be found from the menu. The browser checks run when Chrome/Chromium is found, else skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startServer } from './helpers.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clinic = read('clinic.html'), app = read('index.html');
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';
const SKILL = '[[mock:save_skill {"name":"Polite tone","description":"Write politely","body":"Always greet the person by name."}]]';

async function owner(mail) {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on' });
  const token = (await s.api('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).d.token;
  await s.api('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, token);
  await s.api('/api/clinic/role', { role: 'dental' }, token);
  const state = async () => (await s.api('/api/clinic', undefined, token)).d;
  return { s, token, state };
}

test('UXR-1: an edited social post draft changes the post that will be published', async () => {
  const { s, token, state } = await owner('uxr-post@example.com');
  try {
    assert.equal((await s.api('/api/clinic/social/draft', { topic: 'Free check-up week', platforms: ['Instagram'] }, token)).status, 200);
    const d = (await state()).drafts.find((x) => x.kind === 'post' && x.status === 'pending');
    assert.ok(d, 'a post draft is waiting');
    assert.equal((await s.api('/api/clinic/drafts/edit', { id: d.id, body: 'The words the owner typed' }, token)).status, 200);
    const post = (await state()).posts.find((p) => p.approvalId === d.approvalId);
    assert.equal(post.text, 'The words the owner typed');
  } finally { await s.stop(); }
});

test('UXR-2: an item Chief queued is sent to the owner app with its full text', async () => {
  const { s, token, state } = await owner('uxr-queue@example.com');
  try {
    await s.api('/api/workplace/chat', { message: SKILL, history: [] }, token);
    const v = await state();
    const it = (v.otherApprovals || []).find((a) => a.kind === 'skill');
    assert.ok(it, 'the skill proposal is listed');
    assert.match(it.detail, /Always greet the person by name\./);
    const drafts = new Set(v.drafts.map((d) => d.approvalId));
    assert.ok(!v.otherApprovals.some((a) => drafts.has(a.id)), 'nothing is listed twice');
  } finally { await s.stop(); }
});

test('UXR-1: an edit made on the approval (Bot Mode panel) reaches the draft and the post, without the added lines', async () => {
  const { s, token, state } = await owner('uxr-panel@example.com');
  try {
    await s.api('/api/clinic/social/draft', { topic: 'Free check-up week', platforms: ['Instagram'] }, token);
    const d = (await state()).drafts.find((x) => x.kind === 'post' && x.status === 'pending');
    const typed = 'Typed in the panel\n\nWhatsApp link (opens on your phone, nothing is sent by AaaS): https://wa.me/910000000000';
    assert.equal((await s.api('/api/agents/approval/edit', { id: d.approvalId, request: typed }, token)).status, 200);
    const v = await state();
    assert.equal(v.drafts.find((x) => x.id === d.id).body, 'Typed in the panel');
    assert.equal(v.posts.find((p) => p.approvalId === d.approvalId).text, 'Typed in the panel');
  } finally { await s.stop(); }
});

test('UXR-2: a waiting browser step never shows what would be typed', async () => {
  const { detailOf } = await import('../lib/approvals.js');
  assert.equal(detailOf({ kind: 'browser', input: { into: 'Password', text: 'hunter2' } }), '');
  assert.match(detailOf({ kind: 'cfy', items: [{ tool_slug: 'X_POST', arguments: { text: 'a'.repeat(900) } }] }), /a{900}/);
});

test('UXR-4..8: labels, menus and wording', () => {
  assert.match(clinic, /const label = botMode \? 'Open Dashboard' : 'Full-screen Chief'/);
  assert.match(app, /class="wp-bot-nav"[\s\S]{0,900}data-act="wpUmAppr"/, 'Approvals is in the Bot Mode menu');
  assert.match(clinic, /data-screen="guide"/, 'the Guide has a link');
  assert.match(clinic, /data-act="tour-start"/, 'the tour can be replayed');
  for (const id of ['crm', 'settings']) assert.match(clinic.slice(clinic.indexOf('const TOUR = ['), clinic.indexOf('let tourAt')), new RegExp(`\\['${id}',`));
  assert.doesNotMatch(clinic, /Approve records your OK/);
  assert.doesNotMatch(clinic, /Approving only puts them on this calendar/);
  assert.doesNotMatch(clinic, /WhatsApp \(free QR\)/);
  assert.doesNotMatch(clinic, /on the Outreach screen/);
  assert.doesNotMatch(read('lib/approvals.js'), /from the Outreach screen/);
  assert.match(clinic, /and booking<\/button>/);
  assert.match(clinic, /\.draft textarea \{ display:block; width:100%;/, 'the edit box is full width');
  assert.doesNotMatch(read('lib/festivals.js'), /note: '[^']*GOOGLE_CALENDAR_API_KEY/, 'owners are not shown a server setting');
});

test('UXR in a real browser: edit then Approve, the queue, the dashboard card, the phone menu', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const mail = 'uxr-browser@example.com';
  const { s, token, state } = await owner(mail);
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    await s.api('/api/workplace/chat', { message: SKILL, history: [] }, token);
    const signIn = async (width, height) => {
      const ctx = await browser.newContext({ viewport: { width, height } });
      await ctx.addInitScript((m) => { try { localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); } catch (e) { /* ignore */ } }, mail);
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(s.base + '/clinic');
      await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]');
      await page.locator('#botFrame:not([hidden])').waitFor();
      assert.match(await page.locator('.bot-sw').innerText(), /Open Dashboard/);
      assert.ok(Number.parseFloat(await page.locator('.bot-sw').evaluate((e) => getComputedStyle(e).fontSize)) > 8, 'the word is visible');
      await page.locator('.bot-sw').click();
      await page.locator('.main').waitFor();
      const skip = page.locator('[data-act=ch-skip]');
      await skip.waitFor({ timeout: 4000 }).then(() => skip.click()).catch(() => { /* not shown */ });
      return { page, errors, ctx };
    };

    const desk = await signIn(1360, 860), page = desk.page;
    await page.locator('[data-needs-ok] [data-screen=approvals]').click(); // the Dashboard says what is waiting
    await page.locator('.main[data-screen=approvals]').waitFor();
    const skill = page.locator('[data-other]').filter({ hasText: 'Polite tone' });
    assert.match(await skill.innerText(), /Always greet the person by name\./);
    await skill.locator('[data-decision=approve]').click();
    await skill.waitFor({ state: 'detached' });

    const before = (await state()).drafts.find((d) => d.status === 'pending');
    const card = page.locator(`form[data-act=edit-draft]:has(input[name=id][value="${before.id}"])`);
    await card.locator('textarea').fill('Edited just before approving');
    await card.locator('[data-decision=approve]').click(); // no "Save edit" first
    await card.waitFor({ state: 'detached' });
    assert.equal((await state()).drafts.find((d) => d.id === before.id).body, 'Edited just before approving');

    await page.locator('.side [data-screen=guide]').click();
    await page.locator('.main[data-screen=guide]').waitFor();
    assert.equal(await page.locator('.menu-btn').isVisible(), false, 'no Menu button on a wide screen');
    assert.deepEqual(desk.errors, []);
    await desk.ctx.close();

    const phone = await signIn(375, 780), p = phone.page;
    assert.equal(await p.locator('.side [data-screen=settings]').isVisible(), false, 'the menu starts closed');
    await p.locator('.menu-btn').click();
    await p.locator('.side [data-screen=settings]').click();
    await p.locator('.main[data-screen=settings]').waitFor();
    assert.equal(await p.locator('.side [data-screen=settings]').isVisible(), false, 'choosing a page closes the menu');
    await p.evaluate(() => window.scrollTo(0, 600));
    assert.ok((await p.locator('.menu-btn').boundingBox()).y >= 0, 'the Menu button stays on screen');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(phone.errors, []);
  } finally { await browser.close(); await s.stop(); }
});
