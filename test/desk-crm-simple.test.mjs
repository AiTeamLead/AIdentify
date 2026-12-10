// UXA (desk-crm-simple): Front Desk and CRM are easier to move around in dashboard mode.
// 1 Front Desk shows one WhatsApp line that opens CRM › Inbox (no second copy of the conversations).
// 2 CRM top is one short line, no duplicate "+ New enquiry", and the list tools sit in one row above the table.
// 3 Front Desk and CRM tables are not 440px scroll boxes inside the page.
// 4 Dashboard pipeline tiles open the Pipeline with their own filter.
// 5 Tabs are kept on refresh and browser Back returns to the previous tab.
// The browser check skips when no Chrome/Chromium is found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';
const h = fs.readFileSync(new URL('../clinic.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (a, b) => { const i = h.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = h.indexOf(b, i); assert.ok(j > i, 'missing ' + b); return h.slice(i, j); };

test('1 · Front Desk has one WhatsApp line that opens CRM › Inbox, not the conversations themselves', () => {
  const wa = between('function waInboxHtml()', '\n}\n');
  assert.ok(!/data-act="wa-reply"|data-act="wa-triage"|wa-thread|<details/.test(wa), 'no reply forms, triage buttons or threads on Front Desk');
  assert.match(wa, /data-act="go" data-screen="crm" data-tab="inbox"/, 'a button opens CRM › Inbox');
  assert.match(wa, /Connect WhatsApp/, 'the connect hint stays when WhatsApp is not connected');
  const inbox = between('function inboxThread(', '\n}\n');
  assert.match(inbox, /data-act="wa-triage"/, 'CRM › Inbox still accepts or declines new WhatsApp numbers');
});

test('2 · CRM top: short subtitle, no "+ New enquiry", list tools in one row above the table', () => {
  const c = between('function crmContacts(bar)', '\n}\n');
  assert.ok(!/data-kind="enquiry"/.test(c), '"+ New enquiry" lives in Front Desk only');
  const sub = (c.match(/<h1>CRM<\/h1><p class="sub">([\s\S]*?)<\/p>/) || [])[1] || '';
  assert.ok(sub && sub.length < 120, 'one short subtitle line: ' + sub);
  assert.ok(!/Outreach/.test(sub), 'no old "Outreach" name');
  const tools = (c.match(/<div class="crm-tools">([\s\S]*?)<div class="scroll">/) || [])[1] || '';
  for (const x of ['data-crm-q', 'data-crm-filter', 'data-act="crm-bulk"', 'data-act="crm-bulk-all"']) assert.ok(tools.includes(x), 'tools row holds ' + x);
  assert.match(c, /data-act="crm-clear"/, 'a Clear button when search or a filter is on');
  assert.match(h, /name === 'crm-clear'/, 'Clear is handled');
});

test('3 · Front Desk and CRM tables scroll with the page, not inside a 440px box', () => {
  assert.match(h, /\.main\[data-screen="front"\] \.scroll:not\(\.capped\), \.main\[data-screen="crm"\] \.scroll:not\(\.capped\) \{ max-height:none; \}/);
  assert.match(between('function setCatalogue()', '\n}\n'), /class="scroll capped"/, 'the catalogue, which has no row limit, keeps its box');
});

test('4 · Dashboard pipeline tiles open the Pipeline with their own filter', () => {
  const d = between('function dash()', '\n}\n');
  for (const f of ['hot', 'warm', 'cold', 'due', 'won']) assert.match(d, new RegExp(`'front', 'enquiries', '${f}'\\)`), 'tile sets filter ' + f);
  assert.match(d, /'Leads due today'/, 'the pipeline tile no longer shares the name "Follow-ups due"');
  assert.match(d, /data-f="\$\{f \|\| ''\}"/, 'tiles carry data-f');
  const goAct = h.slice(h.indexOf("if (name === 'go')"), h.indexOf('\n', h.indexOf("if (name === 'go')")));
  assert.match(goAct, /leadFilter = el\.dataset\.f/, 'the go action applies it');
});

test('5 · tabs are kept on refresh; a tab click is a history entry', () => {
  assert.match(h, /sessionStorage\.setItem\('aaas_tabs'/, 'tabs saved in this browser tab');
  assert.match(h, /sessionStorage\.getItem\('aaas_tabs'\)/, 'and read back on load');
  const tabAct = h.slice(h.indexOf("if (name === 'tab')"), h.indexOf('\n', h.indexOf("if (name === 'tab')")));
  assert.match(tabAct, /history\.pushState/, 'a tab click adds a history entry');
  assert.ok(!/history\.replaceState/.test(tabAct), 'it no longer replaces the entry');
  assert.match(between('function navBack()', '\n}\n'), /history\.go\(/, 'the Back button skips the tab steps and returns to the previous section');
});

test('desk/CRM in a real browser: tile filter, tab Back, Back button, refresh, WhatsApp line', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'desk-crm@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Skyline Homes', locations: ['Hyderabad'], services: ['Apartments'], audience: ['Home buyers'], final: true }, A);
    await post('/api/clinic/role', { role: 'realestate' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); if (!sessionStorage.getItem('aaas_view')) sessionStorage.setItem('aaas_view', 'advanced'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.base + '/Realestate');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.waitForFunction(() => typeof go === 'function' && document.querySelector('.kpis'));

    // 4: the Hot tile opens the Pipeline with Hot on
    await page.locator('button.tile[data-f="hot"]').click();
    await page.locator('[data-act=lead-filter][data-f=hot].on').waitFor({ timeout: 10000 });
    // 1: Front Desk shows the one-line WhatsApp link, not the threads
    assert.equal(await page.locator('.main .wa-thread, .main [data-act=wa-reply]').count(), 0, 'no WhatsApp threads on Front Desk');

    // 5: tab → tab, browser Back returns to the first tab
    await page.locator('[data-act=tab][data-screen=front][data-tab=followups]').click();
    await page.locator('[data-act=tab][data-tab=followups].on').waitFor();
    await page.goBack();
    await page.locator('[data-act=tab][data-tab=enquiries].on').waitFor({ timeout: 5000 });
    await page.goForward();
    await page.locator('[data-act=tab][data-tab=followups].on').waitFor({ timeout: 5000 });

    // section change, then the on-page Back button returns to Front Desk on the same tab
    await page.locator('.nav [data-screen=crm]').click();
    await page.locator('[data-act=tab][data-screen=crm][data-tab=campaigns]').click();
    await page.locator('[data-act=tab][data-tab=campaigns].on').waitFor();
    assert.match(await page.locator('[data-act=nav-back]').innerText(), /Front Desk/);
    await page.locator('[data-act=nav-back]').click();
    await page.locator('.main[data-screen=front] [data-act=tab][data-tab=followups].on').waitFor({ timeout: 5000 });

    // refresh keeps the tab
    await page.evaluate(() => go('crm', 'inbox'));
    await page.reload();
    await page.locator('.main[data-screen=crm] [data-act=tab][data-tab=inbox].on').waitFor({ timeout: 15000 });

    // 2: CRM contacts has no "+ New enquiry"
    await page.locator('[data-act=tab][data-screen=crm][data-tab=contacts]').click();
    await page.locator('.crm-tools').waitFor();
    assert.equal(await page.locator('.main [data-act=modal][data-kind=enquiry]').count(), 0);
    assert.deepEqual(errors, [], 'no page errors');
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});
