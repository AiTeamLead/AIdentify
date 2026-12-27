// UX-1: every sign-in opens Bot Mode; a page reload keeps the view the user was on. The browser check runs when a
// Chrome/Chromium is found (BROWSER_EXECUTABLE or a default install) and otherwise skips, like test/ui-controls.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startServer } from './helpers.mjs';

const clinic = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';

test('UX-1: password login, demo and the Google redirect each mark a fresh sign-in; applyBot consumes it', () => {
  assert.match(clinic, /let freshSignIn = false;/);
  assert.match(clinic, /token = d\.token; localStorage\.setItem\('aaas_clinic_token', token\); freshSignIn = true;[^\n]*\n\s*await reload\(\)/, 'password login');
  assert.match(clinic, /const d = await api\('\/api\/clinic\/demo', \{\}\);\s*token = d\.token; localStorage\.setItem\('aaas_clinic_token', token\); freshSignIn = true;/, 'demo');
  assert.match(clinic, /if \(hash\.get\('as_auth'\)\) \{ token = hash\.get\('as_auth'\); localStorage\.setItem\('aaas_clinic_token', token\); freshSignIn = true;/, 'Google redirect');
  const apply = clinic.slice(clinic.indexOf('function applyBot()'), clinic.indexOf('function applyBot()') + 600);
  assert.match(apply, /const fresh = freshSignIn; freshSignIn = false;/);
  assert.match(apply, /if \(fresh\) \{ try \{ sessionStorage\.removeItem\('aaas_view'\); sessionStorage\.removeItem\('aaas_tabs'\); \} catch \(e\) \{\} writeBot\(true\);/);
  assert.match(apply, /const h = fresh \? 'bot' : viewHint\(\);/);
  // a plain page load with a stored token never sets the flag, so a reload keeps the tab's view
  assert.equal((clinic.match(/freshSignIn = true/g) || []).length, 3);
  // finishing onboarding still lands on the Dashboard and clears the flag
  assert.match(clinic, /state = clinic; syncPath\(\); onbReset\(\); freshSignIn = false;\s*advanced = true; botMode = false;/);
});

test('UX-1 in a real browser: sign in → Bot Mode; Dashboard sticks on reload; the next sign-in is Bot Mode again', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'botdefault@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, A);
    await post('/api/clinic/role', { role: 'dental' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    await ctx.addInitScript((m) => { try { localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('aaas_bot_mode:' + m, '0'); } catch (e) { /* ignore */ } }, mail); // the old default: Dashboard remembered
    const page = await ctx.newPage();
    const signIn = async () => { await page.goto(s.base + '/clinic'); await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]'); };
    const botShown = () => page.locator('#botFrame:not([hidden])').waitFor({ timeout: 8000 }).then(() => true, () => false);
    await signIn();
    assert.ok(await botShown(), 'sign-in opens Bot Mode even though the Dashboard was remembered');
    await page.locator('.bot-sw').click(); // "Dashboard"
    await page.locator('.main').waitFor();
    await page.reload();
    await page.locator('.main').waitFor();
    assert.equal(await page.locator('#botFrame:not([hidden])').count(), 0, 'a reload keeps the Dashboard');
    const skip = page.locator('[data-act=ch-skip]'); // the one-time "connect your channels" step covers the sidebar
    await skip.waitFor({ timeout: 4000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.click('button[data-act=logout]');
    await page.locator('form[data-act=auth]').waitFor();
    await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]');
    assert.ok(await botShown(), 'the next sign-in is Bot Mode again');
  } finally { await browser.close(); await s.stop(); }
});
