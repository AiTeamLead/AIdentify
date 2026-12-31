// FUN-2: the Funnels screen in a real browser, and the pop-up on somebody else's website.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';

const PW = 'Tr1ckyHorse#Blue92';
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
// a 40×40 orange PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMUlEQVR4nO3NQQ0AAAgEIC9/aE3hBw8qkE2nUw8RiUQikUgkEolEIpFIJBKJ5AYLVbkBT0QNXbwAAAAASUVORK5CYII=';

test('owner makes, publishes and embeds a funnel; a visitor signs up through the pop-up', { skip: !CHROME, timeout: 180000 }, async () => {
  const { chromium } = await import('playwright');
  const srv = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  const b = await chromium.launch({ executablePath: CHROME });
  let site;
  try {
    const tok = (await srv.api('/api/auth/signup', { email: 'ui@example.com', name: 'Owner', password: PW })).d.token;
    await srv.api('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, tok);
    await srv.api('/api/clinic/role', { role: 'marketing' }, tok);
    await srv.api('/api/connectors/prompt', { id: 'channels' }, tok);
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('dialog', (d) => d.accept());
    await p.addInitScript((t) => { if (window === window.top) { localStorage.setItem('aaas_clinic_token', t); localStorage.setItem('aaas_clinic_advanced', '1'); } }, tok);
    await p.goto(srv.base + '/marketing');
    await p.getByText('Skip tour').click({ timeout: 8000 }).catch(() => {});
    await p.locator('[data-screen="funnels"]').first().click();
    await p.getByRole('button', { name: 'Got it' }).click({ timeout: 4000 }).catch(() => {});
    await p.locator('[data-fun="create"][data-type="quiz"]').click();
    const preview = p.frameLocator('.fun-preview');
    await preview.locator('h1').waitFor();
    await p.locator('[data-funf="headline"]').fill('My new headline');
    await preview.locator('h1', { hasText: 'My new headline' }).waitFor();
    await p.locator('[data-funfile]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
    await preview.locator('img').waitFor();
    await p.waitForTimeout(500);
    assert.ok(await preview.locator('img').evaluate((i) => i.naturalWidth > 0), 'the picture shows in the preview');
    await p.locator('[data-fun="publish"]').click();
    await p.locator('[data-fun="qr"]').click();
    await p.locator('img[alt^="QR code"]').waitFor();
    await p.locator('[data-fun="followup"]').click();
    await p.waitForTimeout(1500);
    await p.locator('[data-fun="followup"]').click();
    await p.waitForTimeout(1500);
    const wfs = (await srv.api('/api/workflows', undefined, tok)).d.workflows;
    assert.equal(wfs.length, 1, 'a second click makes no second workflow');
    assert.equal(wfs[0].status, 'enabled');

    const code = (await srv.api('/api/funnels', undefined, tok)).d.funnels[0].code;
    site = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><body><h1>Shop</h1><script src="${srv.base}/funnel.js" data-funnel="${code}" data-mode="popup" data-delay="0"></script></body>`); });
    await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
    const v = await b.newPage();
    await v.goto('http://localhost:' + site.address().port);
    const f = v.frameLocator('iframe');
    await f.locator('.opt').first().click();
    await f.locator('.step:not([hidden]) .opt').first().click();
    await f.locator('#name').fill('Ravi');
    await f.locator('#phone').fill('12345'); // not a phone number
    await f.locator('#email').fill('ravi@example.com');
    await f.locator('input[name=consent]').check();
    await f.locator('button[type=submit]').click();
    await f.locator('[role=alert]').waitFor();
    assert.ok(await f.locator('[role=alert]').isVisible(), 'the quiz shows what was wrong');
    assert.equal(await f.locator('#name').inputValue(), 'Ravi', 'typed values are kept');
    assert.equal(await f.locator('input[type=radio]:checked').count(), 2, 'answers are kept');
    await f.locator('#phone').fill('9876543210');
    await f.locator('button[type=submit]').click();
    await f.locator('[data-done]').waitFor();
    await f.locator('[data-close]').click();
    await v.waitForTimeout(300);
    assert.equal(await v.locator('iframe').count(), 0, 'the pop-up closed');
  } finally { site?.close(); await b.close(); await srv.stop(); }
});
