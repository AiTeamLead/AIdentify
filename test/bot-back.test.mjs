// UI-12: in Bot Mode, a tab opened from the account menu (Playbooks, Contacts, …) has a "Back to chat" button, and the
// browser Back button returns to the Bot Mode chat instead of the clinic Dashboard. The browser check runs when a
// Chrome/Chromium is found (BROWSER_EXECUTABLE or a default install) and otherwise skips, like test/bot-default.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startServer } from './helpers.mjs';

const wp = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';

test('UI-12: the workplace topbar has a Bot Mode back button, shown only off the chat tab', () => {
  assert.match(wp, /<button[^>]*id="botBack"[^>]*data-act="botBack"[^>]*aria-label="Back to chat"/, 'button markup');
  const rs = wp.slice(wp.indexOf('function renderStatic()'), wp.indexOf('function renderStatic()') + 2000);
  assert.match(rs, /\$\('#botBack'\)\.classList\.toggle\('hide',!\(botMode&&user&&tab!=='My Workplace'\)\)/, 'renderStatic shows it only in Bot Mode, off the chat');
  assert.match(rs, /botHist\(\)/, 'renderStatic keeps the frame history in step with the tab');
  assert.match(wp, /act==='botBack'\)go\('My Workplace'\)/, 'click handler');
  assert.match(wp, /act==='goHome'\)\{\$\('#userPop'\)\.classList\.add\('hide'\);go\(botMode\?'My Workplace':tabsFor\(\)\[0\]\[0\]\)\}/, 'in Bot Mode the logo goes back to the chat');
});

test('UI-12: the history entry is Bot Mode only and capped at one', () => {
  const fn = wp.slice(wp.indexOf('function botHist()'), wp.indexOf('function botHist()') + 900);
  assert.match(fn, /if\(!botMode\|\|!user\|\|tab===botTabSeen\)return;/, 'Bot Mode only');
  assert.match(fn, /if\(st\)history\.replaceState\(\{botTab:tab\},''\);else history\.pushState\(\{botTab:tab\},''\)/, 'push once, then replace');
  assert.match(fn, /if\(tab===W\)\{if\(st\)history\.back\(\)\}/, 'returning to the chat uses up the entry');
  assert.match(wp, /window\.addEventListener\('popstate',e=>\{if\(!botMode\|\|!user\)return;/, 'popstate is Bot Mode only');
  assert.equal((wp.match(/history\.pushState/g) || []).length, 1, 'one pushState in the workplace');
});

test('UI-12 in a real browser: Playbooks → Back to chat; Playbooks → browser Back stays in Bot Mode', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'botback@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, A);
    await post('/api/clinic/role', { role: 'dental' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    await ctx.addInitScript((m) => { try { localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); } catch (e) { /* ignore */ } }, mail);
    const page = await ctx.newPage();
    // the clinic Dashboard first, so a Back that escapes the frame would land on it (the bug)
    await page.goto(s.base + '/clinic'); await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]');
    await page.locator('#botFrame:not([hidden])').waitFor({ timeout: 15000 });
    const f = page.frameLocator('#botFrame');
    // the toolbar Back button: history.back() on the top page walks the same joint history. page.goBack() waits for a
    // top-level load, and a Back that stays inside the frame never makes one
    const browserBack = () => page.evaluate(() => history.back());
    const openPlaybooks = async () => {
      await f.locator('.wp-user').click();
      await f.locator('#wpUM [data-act=wpUmGo][data-go=Playbooks]').click();
      await f.locator('#pbPage').waitFor({ timeout: 8000 });
    };
    // body.wp-full = the full-screen chat; the body itself has no height there (.wp is fixed), so wait for it attached
    const onChat = () => f.locator('body.wp-full').waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false);
    await f.locator('.wp-user').waitFor({ timeout: 20000 });
    assert.equal(await f.locator('#botBack').isVisible(), false, 'no back button on the chat itself');

    await openPlaybooks();
    assert.ok(await f.locator('#botBack').isVisible(), 'Playbooks shows Back to chat');
    await f.locator('#botBack').click();
    assert.ok(await onChat(), 'Back to chat returns to the Bot Mode chat');
    assert.equal(await f.locator('#botBack').isVisible(), false);

    await openPlaybooks();
    await browserBack();
    assert.ok(await onChat(), 'browser Back returns to the Bot Mode chat');
    assert.equal(await page.locator('#botFrame:not([hidden])').count(), 1, 'still in Bot Mode, not the clinic Dashboard');

    // two tabs in a row (Playbooks, then Settings from the topbar menu) still need only one Back
    await openPlaybooks();
    await f.locator('#avatarBtn').click();
    await f.locator('#userPop [data-act=goSettings]').click();
    await browserBack();
    assert.ok(await onChat(), 'one Back after two tabs');
    assert.equal(await page.locator('#botFrame:not([hidden])').count(), 1, 'still in Bot Mode');
  } finally { await browser.close(); await s.stop(); }
});
