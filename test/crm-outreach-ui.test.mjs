// CRM -> Outreach in a real browser: upload a contact file in the CRM, tick people, say what to tell them, Chief drafts it for the channel the
// people have details for, the owner ticks the consent box, and the campaign waits in the CRM's Campaigns tab for one approval.
// Skips when no Chrome/Chromium is found, like test/ui-controls.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
import fs from 'node:fs';
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';

test('CRM -> Outreach: upload, tick, one prompt box, draft, consent, a campaign waiting for approval', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'crm-out@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A);
    await post('/api/clinic/role', { role: 'marketing' }, A);
    await post('/api/channels/whatsapp/mock', { action: 'link', owner: '919800011199' }, A);
    await post('/api/clinic/setup/finish', { tone: 'Short', phone: '919876543210', ack: true, demoKey: true }, A); // the owner's own mobile, where the test message goes
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); sessionStorage.setItem('aaas_view', 'crm'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(s.base + '/clinic');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });

    // the sidebar has no Outreach item; Campaigns is a CRM tab
    await page.locator('[data-act=up-open]').waitFor();
    assert.equal(await page.locator('.side [data-screen=outreach]').count(), 0);
    assert.equal(await page.locator('[role=tab][data-tab=campaigns]').count(), 1);

    // upload
    await page.locator('[data-act=up-open]').click();
    const csv = ['Name,Mobile number', 'Asha Rao,98765 43210', 'Ben Cole,98765 43211', 'Chitra Nair,98111 22233', 'No Number,'].join('\n');
    await page.locator('[data-up-file]').setInputFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByText('leads: 4 rows').waitFor();
    await page.locator('[data-up-consent]').check();
    await page.getByRole('button', { name: /^Add 3 to my CRM/ }).click();
    await page.getByText('3 added to your CRM').waitFor();

    // tick two and message them
    await page.locator('input[aria-label="Tick Asha Rao"]').check();
    await page.locator('input[aria-label="Tick Ben Cole"]').check();
    await page.locator('[data-act=crm-bulk]').click();
    await page.getByRole('heading', { name: /^Message 2 / }).waitFor();
    assert.equal(await page.locator('[data-out-chan=whatsapp]').isChecked(), true, 'WhatsApp chosen from the phone numbers');
    assert.equal(await page.locator('[data-out-chan=email]').isDisabled(), true, 'nobody has an email, so Email cannot be chosen');
    await page.locator('[data-out-in="w.note"]').fill('We have a free first month for new clients until Friday.');
    await page.locator('[data-out=draft]').click();
    const body = page.locator('[data-out-msg="whatsapp.body"]');
    await body.waitFor();
    assert.match(await body.inputValue(), /\{\{business_name\}\}/);
    // without the consent tick nothing is created
    await page.locator('[data-out=create]').click();
    await page.getByText('Tick the box to confirm these people agreed').waitFor();
    await page.locator('[data-out-consent]').check();
    // OUT-SCHED: "Later" enables the date and time and fills tomorrow 9:00; a time in the past is refused
    assert.equal(await page.locator('[data-out-in="w.startAt"]').isDisabled(), true, 'the time is off while "as soon as I approve it" is chosen');
    await page.locator('[data-out-when=later]').check();
    const at = page.locator('[data-out-in="w.startAt"]'); assert.match(await at.inputValue(), /T09:00$/, 'tomorrow 9:00 is the default');
    await at.fill('2020-01-01T09:00'); await page.locator('[data-out=create]').click();
    await page.getByText('Pick a start time in the future').waitFor();
    await page.locator('[data-out-in="w.startAt"]').fill(await at.inputValue().then(() => { const d = new Date(Date.now() + 2 * 86400e3); d.setHours(9, 0, 0, 0); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T09:00'; }));
    await page.locator('[data-out=create]').click();
    const picker = page.locator('[data-out-sel]'); await picker.waitFor();
    assert.match(await picker.locator('option:checked').innerText(), /Waiting for your approval/, 'the new campaign waits for one approval');
    await page.getByText(/Scheduled: sending starts/).waitFor();
    // OUT-TEST: a test to the owner's own number before anything is approved
    await page.getByText(/The test goes to your own WhatsApp, •+210/).waitFor();
    assert.equal(await page.locator('[data-out-in="misc.testto"]').count(), 0, 'no number is typed: it only goes to the owner');
    await page.getByRole('button', { name: 'Send me a test' }).click();
    await page.getByText(/Test sent to 919876543210/).waitFor();
    await page.getByText('1 test sent').waitFor();
    assert.equal(await page.locator('[role=tab][data-tab=campaigns][aria-selected=true]').count(), 1, 'the campaign is shown under CRM > Campaigns');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});
