// CRM-SEL: the CRM contacts table has a "tick everyone shown" box in its header. It ticks only the rows on screen (after search
// and filter), shows a part-ticked state when some are ticked, and "Message ticked people" then gets all of them.
// The browser check skips when no Chrome/Chromium is found, like test/crm-outreach-ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';
const h = fs.readFileSync(new URL('../clinic.html', import.meta.url), 'utf8');

test('the CRM table header has a select-all box wired to the row boxes', () => {
  const table = h.slice(h.indexOf('<div class="scroll"><table><thead><tr>', h.indexOf('function crmRows()')), h.indexOf('Showing the first 50'));
  assert.match(table, /<th>\$\{[^}]*data-crm-all[^}]*\}<\/th><th>Name<\/th>/, 'the first header cell holds the box');
  assert.match(table, /aria-label="Tick everyone shown"/, 'it has an accessible name');
  assert.ok(h.includes("e.target.closest('[data-crm-all]')") || h.includes('[data-crm-all]'), 'a change handler reads it');
});

test('CRM-SEL in a real browser: tick everyone shown, part-ticked state, search narrows it, bulk message gets them all', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', SAMPLE_DATA: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'crm-sel@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A);
    await post('/api/clinic/role', { role: 'marketing' }, A);
    const csv = ['Name,Mobile number', 'Asha Rao,98765 43210', 'Ben Cole,98765 43211', 'Chitra Nair,98111 22233'].join('\n');
    await post('/api/clinic/contacts/upload', { csv, file: 'people.csv', consent: true }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); sessionStorage.setItem('aaas_view', 'crm'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.base + '/clinic');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    const all = page.locator('[data-crm-all]'), rows = page.locator('[data-crm-pick]');
    await all.waitFor({ timeout: 30000 });
    const n = await rows.count(); assert.ok(n >= 3, 'the three uploaded people can be ticked: ' + n);
    const ticked = () => page.locator('[data-crm-pick]:checked').count();

    await all.check();
    assert.equal(await ticked(), n, 'every shown row is ticked');
    await rows.first().uncheck();
    assert.equal(await all.evaluate((x) => x.indeterminate), true, 'part-ticked when one row is off');
    assert.equal(await all.isChecked(), false);
    await rows.first().check();
    assert.equal(await all.isChecked(), true, 'ticking the last one ticks the header again');
    await all.uncheck();
    assert.equal(await ticked(), 0, 'unticking clears every row');

    // search narrows the list: the header box ticks only what is shown
    await page.locator('[data-crm-q]').fill('Asha');
    await page.waitForFunction(() => document.querySelectorAll('[data-crm-pick]').length === 1);
    await page.locator('[data-crm-all]').check();
    assert.equal(await ticked(), 1, 'only Asha, the one row shown');

    // "Message ticked people" gets everyone ticked with the header box
    await page.locator('[data-crm-q]').fill('');
    await page.waitForFunction((k) => document.querySelectorAll('[data-crm-pick]').length === k, n);
    assert.equal(await page.locator('[data-crm-all]').isChecked(), false, 'a new list starts unticked');
    await page.locator('[data-crm-all]').check();
    await page.locator('[data-act=crm-bulk]').click();
    await page.getByText(new RegExp(`\\b${n} (people|contacts)\\b`)).first().waitFor({ timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await s.stop(); }
});
