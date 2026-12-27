// The first-customer fixes on the owner's screen, in a real browser (docs/FIX-REPORT.md, 27 Dec 2026): first-visit windows one at a time, an
// Instagram enquiry without a phone that comes out Hot with a draft that answers it, a contact file with one bad row, and a Usage page without
// our costs. Skips when no Chrome/Chromium is found, like test/crm-outreach-ui.test.mjs; GitHub's test run has one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const POPUPS = '.tour, .channels-step, .chief-tip';

test('SELL-1 in a real browser, on a laptop and on a phone', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async (t) => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', SAMPLE_DATA: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    for (const [device, viewport] of [['laptop', { width: 1360, height: 900 }], ['phone', { width: 390, height: 844 }]]) await t.test(device, async () => {
      const tok = (await post('/api/auth/signup', { email: device + '-ui@example.com', name: 'Owner One', password: 'Tr1ckyHorse#Blue92' })).token;
      await post('/api/clinic/profile', { biz: 'Smile 24 Dental', locations: ['Hyderabad'], services: ['Teeth whitening', 'Dental check-up'], audience: ['Families'], final: true }, tok);
      await post('/api/clinic/role', { role: 'dental' }, tok);
      await post('/api/clinic/setup/finish', { tone: 'Short', phone: '919876543210', ack: true, demoKey: true }, tok);
      const ctx = await browser.newContext({ viewport });
      await ctx.addInitScript((k) => { try { localStorage.setItem('aaas_clinic_token', k); localStorage.setItem('as_theme', 'light'); } catch { /* storage blocked */ } }, tok);
      const page = await ctx.newPage(), errors = []; page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), device + ': ' + what + ' fits the width');
      await page.goto(s.base + '/clinic#dash');

      // POP-1: whatever is due comes one window at a time
      await page.locator(POPUPS).first().waitFor();
      let seen = 0;
      for (; seen < 6 && await page.locator(POPUPS).count(); seen++) {
        assert.equal(await page.locator(POPUPS).count(), 1, 'one window at a time');
        await page.locator('[data-act=tour][data-step="0"], [data-act=ch-skip], [data-act=chief-tip-close]').first().click();
        await page.waitForTimeout(400);
      }
      assert.ok(seen >= 1 && seen < 6, 'each window closes, saw ' + seen);

      // SOC-1 and LEAD-1: an Instagram enquiry with a username and no phone
      await page.goto(s.base + '/clinic#front'); await page.reload();
      await page.locator('[data-act=modal][data-kind=enquiry]').first().click();
      const form = page.locator('form[data-act=add-enq]'); await form.waitFor(); await fits('the enquiry form');
      await form.locator('[name=name]').fill('Test Bride'); await form.locator('[name=channel]').selectOption('Instagram');
      await form.locator('[name=message]').fill('I want teeth whitening before my wedding on 28 December. My budget is ₹15k. Can I come on Saturday morning?');
      await form.locator('button[type=submit]').click();
      await page.getByText('Give a phone number, or their username or email').waitFor();
      await form.locator('[name=contact]').fill('@test.bride'); await form.locator('button[type=submit]').click();
      await form.waitFor({ state: 'detached' });
      const row = page.locator('tr', { hasText: 'Test Bride' }).first(); await row.waitFor();
      const words = await row.innerText(); assert.match(words, /@test\.bride/); assert.match(words, /Hot \d+/); assert.doesNotMatch(words, /undefined|null/);
      await fits('the enquiry list');

      // LEAD-2: the draft answers what was asked
      await page.goto(s.base + '/clinic#recall'); await page.reload(); // Front Desk › Follow-ups
      await page.locator('tr', { hasText: 'Test Bride' }).locator('[data-act=modal][data-kind=msg]').first().click();
      const draft = page.locator('form[data-act=msg-draft]'); await draft.waitFor();
      const text = await draft.locator('textarea').inputValue();
      assert.match(text, /about teeth whitening/i); assert.match(text, /Saturday morning/); assert.match(await draft.innerText(), /@test\.bride/);
      await draft.locator('[data-act=modal-close]').click();

      // UP-1: one bad row is named and skipped, the other two are added
      await page.goto(s.base + '/clinic#crm'); await page.reload();
      await page.locator('[data-act=up-open]').first().click();
      const csv = ['name,phone', 'Test Customer Two,9000000002', 'Test Customer Three,9000000003', 'Test Bad Phone,12345'].join('\n');
      await page.locator('[data-up-file]').setInputFiles({ name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await page.getByText('Row 4 (Test Bad Phone)').waitFor(); await fits('the skipped rows');
      await page.locator('[data-up-consent]').check();
      await page.getByRole('button', { name: /^Add 2 to my CRM/ }).click();
      await page.getByText('2 added to your CRM').waitFor();

      // COST-1: no tokens, no cost to us
      await page.goto(s.base + '/clinic#usage'); await page.reload();
      await page.getByRole('heading', { name: 'AI usage', exact: true }).waitFor(); await page.getByText('AI tasks this month').waitFor();
      const usage = await page.locator('main').innerText(); assert.doesNotMatch(usage, /token|\$\d|AI usage and cost/i); await fits('the Usage page');
      assert.deepEqual(errors, [], 'no script errors on any of these screens');
      await ctx.close();
    });
  } finally { await browser.close(); await s.stop(); }
});
