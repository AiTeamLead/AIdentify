// MAIL-7 in a real browser: Settings > Integrations, type the address, type the code, Amazon confirms, ready.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';
import { fakeSMTP } from './mocks.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }

test('an owner confirms their own sending address from Settings', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  let confirmed = false;
  const api = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ VerifiedForSendingStatus: confirmed, DkimAttributes: { Tokens: ['a', 'b', 'c'] } })); }); });
  await new Promise((ok) => api.listen(0, '127.0.0.1', ok));
  const smtp = await fakeSMTP();
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', EMAIL_PROVIDER: 'ses', SES_SMTP_HOST: '127.0.0.1', SES_SMTP_PORT: String(smtp.port), SES_SMTP_USER: 'u', SES_SMTP_PASS: 'p', SES_FROM: 'no-reply@app.example', SMTP_ALLOW_PRIVATE: 'on',
    SES_ACCESS_KEY_ID: 'k', SES_SECRET_ACCESS_KEY: 's', SES_REGION: 'ap-south-1', SES_API_URL: 'http://127.0.0.1:' + api.address().port });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'owner@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: 'Tr1ckyHorse#Blue92' })).token;
    await post('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A);
    await post('/api/clinic/role', { role: 'marketing' }, A);
    await post('/api/clinic/setup/finish', { tone: 'Short', phone: '919876543210', ack: true, demoKey: true }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); sessionStorage.setItem('aaas_view', 'crm'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.base + '/clinic');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.locator('[data-screen=settings]').first().click();
    await page.locator('[data-tab=integrations]').first().click();
    await page.locator('input[name=address]').fill('hello@pixel.example');
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await page.locator('input[name=code]').waitFor();
    await page.locator('input[name=code]').fill(/Your code is (\d{6})/.exec(smtp.mails.at(-1).data)[1]);
    await page.getByRole('button', { name: 'Confirm' }).click();
    await page.getByText('confirmation link').waitFor();
    confirmed = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await page.getByText('Your emails go out from').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await s.stop(); await smtp.close(); api.close(); }
});
