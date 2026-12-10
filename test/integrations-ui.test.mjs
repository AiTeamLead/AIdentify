// UI-13: Settings › Integrations cards say what each integration does in one or two plain lines. Technical setup (env var names,
// callback URLs, developer-portal steps) is never printed on a card: when Connect fails, a pop-up says what happened, why, and
// what to do, with the developer details folded away. The browser check skips when no Chrome/Chromium is found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';
const h = fs.readFileSync(new URL('../clinic.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (a, b) => { const i = h.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = h.indexOf(b, i); assert.ok(j > i, 'missing ' + b); return h.slice(i, j); };

test('each integration card says what it does in one or two short lines, with no setup jargon', () => {
  const list = between('const INTEGRATIONS = [', '];');
  const notes = [...list.matchAll(/\['[^']+', '[^']+', '((?:[^'\\]|\\.)*)'\]/g)].map((m) => m[1]);
  assert.ok(notes.length >= 7, 'found the cards: ' + notes.length);
  for (const n of notes) {
    assert.ok(n.length <= 120, 'one or two short lines: ' + n);
    assert.ok((n.match(/[.!?](\s|$)/g) || []).length <= 2, 'at most two sentences: ' + n);
    assert.ok(!/[A-Z]{2,}_[A-Z_]{2,}|\.env|developer\.|Callback|OAuth|Composio/.test(n), 'no setup jargon on the card: ' + n);
  }
});

test('the cards print no env var names or callback URLs; the live domain is not hard-coded', () => {
  const cards = between('function setIntegrations()', '\n}\n');
  const x = between('function xSetup()', '\n}\n');
  for (const [name, src] of [['setIntegrations', cards], ['xSetup', x]]) {
    assert.ok(!/X_CLIENT_ID|LINKEDIN_CLIENT_ID|LINKEDIN_ORG_ID|X_CLIENT_SECRET/.test(src), name + ' prints no env var names');
    assert.ok(!/xSetupApi\(\)|liSetup\(\)/.test(src), name + ' does not inline the developer setup');
  }
  assert.ok(!h.includes('phanindramalladi.online'), 'callback URLs come from the server, not a hard-coded domain');
});

test('the pop-up explains every connect failure in plain words: what happened, why, what to do, developer details folded', () => {
  assert.match(h, /function integPopup\(/);
  const pop = between('function integPopup(', '\n}\n');
  assert.match(pop, /role="dialog"/); assert.match(pop, /aria-modal="true"/);
  assert.match(pop, /What happened/); assert.match(pop, /What to do/);
  assert.match(pop, /<details[^>]*>\s*<summary[^>]*>Details for your developer<\/summary>/);
  assert.match(pop, /Escape/, 'Esc closes it');
  const help = between('const INTEG_HELP = {', '\n};');
  for (const code of ['x_needs_app', 'needs_https', 'not_configured', 'not_available', 'composio', 'closed', 'timeout', 'no_link', 'blocked']) assert.ok(new RegExp('\\b' + code + ':').test(help), 'plain words for ' + code);
  assert.match(h, /data-act="integ-why"/, 'a failed card offers "What happened?" to reopen the pop-up');
});

test('UI-13 in a real browser: X without an X app → the pop-up says what happened; Esc closes it; the card stays short', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'integ-ui@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A);
    await post('/api/clinic/role', { role: 'marketing' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); sessionStorage.setItem('aaas_view', 'settings'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.base + '/clinic');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.waitForFunction(() => typeof go === 'function');
    await page.evaluate(() => go('settings', 'integrations'));
    const xBtn = page.locator('[data-act=integ-connect][data-id="cx:twitter"]');
    await xBtn.waitFor({ timeout: 30000 });
    const card = xBtn.locator('xpath=ancestor::div[contains(@class,"conn")][1]');
    const cardText = (await card.innerText()).replace(/\s+/g, ' ');
    assert.ok(!/X_CLIENT_ID|developer\.x\.com|callback/i.test(cardText), 'the X card has no setup jargon: ' + cardText);

    await xBtn.click();
    const dlg = page.getByRole('dialog');
    await dlg.waitFor({ timeout: 20000 });
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    assert.match(text, /What happened/); assert.match(text, /What to do/);
    assert.equal(await dlg.locator('details').first().evaluate((d) => d.open), false, 'developer details start folded');
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    await page.locator('[data-act=integ-why][data-id="cx:twitter"]').click();
    await page.getByRole('dialog').waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await s.stop(); }
});
