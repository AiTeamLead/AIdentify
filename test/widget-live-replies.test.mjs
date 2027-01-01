
// WIDGET-3: live replies. Visitors poll GET /c/<token>/messages for replies sent after their message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';
import * as F from '../lib/frontdesk.js';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }

const PW = 'Tr1ckyHorse#Blue92';
async function setup(s, email) {
  const tok = (await s.api('/api/auth/signup', { email, name: 'Owner', password: PW })).d.token;
  await s.api('/api/frontdesk', { enabled: true, auto: 'needs_approval', faqs: [{ q: 'What are your opening hours', a: 'We are open 10 am to 7 pm.' }] }, tok);
  const token = (await s.api('/api/frontdesk/widget', {}, tok)).d.widget.token;
  return { tok, token };
}
const sendMsg = (s, token, visitor, text) => fetch(s.base + '/c/' + token + '/message', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text, visitor }) });
const poll = (s, token, visitor, since) => fetch(s.base + '/c/' + token + '/messages?visitor=' + encodeURIComponent(visitor) + (since ? '&since=' + encodeURIComponent(since) : ''));

test('an approved reply appears through polling, scoped to that visitor', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const { tok, token } = await setup(s, 'live1@example.com');
    const a = 'visitorAAAA1', b = 'visitorBBBB2';
    const sent = await (await sendMsg(s, token, a, 'What are your opening hours')).json();
    assert.equal(sent.waiting, true, 'reply waits for approval');
    assert.ok(sent.messages.every((m) => m.id), 'POST messages carry ids for dedupe');
    assert.equal(sent.messages.some((m) => m.dir === 'out'), false);
    await sendMsg(s, token, b, 'Hello from another visitor');
    const before = await poll(s, token, a);
    assert.equal(before.status, 200);
    const b0 = await before.json();
    assert.deepEqual(b0.messages, [], 'nothing is delivered before approval');
    assert.equal(b0.waiting, true);

    const convs = (await s.api('/api/channels', undefined, tok)).d.conversations;
    const conv = convs.find((c) => c.peer === a);
    const full = (await s.api('/api/channels/conversations/' + conv.id, undefined, tok)).d.conversation;
    const draft = full.messages.find((m) => m.dir === 'out' && m.status === 'draft');
    assert.ok(draft && draft.approval_id, 'draft reply exists');
    const ok = await s.api('/api/agents/approval', { id: draft.approval_id, decision: 'approve' }, tok);
    assert.equal(ok.status, 200, JSON.stringify(ok.d));

    const after = await (await poll(s, token, a)).json();
    assert.equal(after.messages.length, 1);
    assert.equal(after.messages[0].dir, 'out');
    assert.match(after.messages[0].body, /10 am to 7 pm/);
    assert.ok(after.cursor);
    const again = await (await poll(s, token, a, after.cursor)).json();
    assert.deepEqual(again.messages, [], 'since cursor returns only newer replies');

    const other = await (await poll(s, token, b)).json();
    assert.equal(other.messages.some((m) => /10 am to 7 pm/.test(m.body)), false, "another visitor id cannot read this visitor's replies");
    const stranger = await (await poll(s, token, 'visitorZZZZ9')).json();
    assert.deepEqual(stranger.messages, [], 'unknown visitor id gets nothing');
  } finally { await s.stop(); }
});

test('a manual owner reply to the web chat appears through polling', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const { tok, token } = await setup(s, 'live2@example.com');
    const v = 'visitorMMMM3';
    await sendMsg(s, token, v, 'Can someone call me?');
    const conv = (await s.api('/api/channels', undefined, tok)).d.conversations.find((c) => c.peer === v);
    const r = await s.api('/api/channels/send', { channel: 'webchat', conversation_id: conv.id, body: 'Sure, we will call you at 5 pm.', confirm: true }, tok);
    assert.equal(r.status, 200, JSON.stringify(r.d));
    assert.equal(r.d.sent, true, JSON.stringify(r.d));
    const got = await (await poll(s, token, v)).json();
    assert.ok(got.messages.some((m) => m.body === 'Sure, we will call you at 5 pm.'), JSON.stringify(got));
  } finally { await s.stop(); }
});

test('polling rejects a bad or replaced token and a missing visitor id', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const { tok, token } = await setup(s, 'live3@example.com');
    assert.equal((await poll(s, '0'.repeat(32), 'visitorAAAA1')).status, 404);
    assert.ok([401, 404].includes((await poll(s, 'not-a-token', 'visitorAAAA1')).status));
    assert.equal((await fetch(s.base + '/c/' + token + '/messages')).status, 400);
    assert.equal((await poll(s, token, 'bad id!')).status, 400);
    const replaced = (await s.api('/api/frontdesk/widget', {}, tok)).d.widget.token;
    assert.notEqual(replaced, token);
    assert.equal((await poll(s, token, 'visitorAAAA1')).status, 404, 'replaced widget token stops working');
    assert.equal((await poll(s, replaced, 'visitorAAAA1')).status, 200);
  } finally { await s.stop(); }
});

test('the widget script polls, dedupes, stores history and shows an unread dot', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const { token } = await setup(s, 'live4@example.com');
    const script = await (await fetch(s.base + '/c/' + token + '.js')).text();
    for (const x of ["/messages?visitor=", 'panel.hidden?20000:4000', 'document.hidden', "'aidc-h-'+t", 'unread', 'function addMsg', 'seen[id]']) assert.ok(script.includes(x), 'script contains ' + x);
    assert.ok(!script.includes("log.innerHTML='';paint(d)"), 'POST response merges instead of replacing the log');
    new Function(script);
  } finally { await s.stop(); }
});

test('the widget turns HTTP and HTTPS URLs into safe links, including live replies and saved history', { skip: (!EXE || !pw) && 'no browser', timeout: 60000 }, async () => {
  const token = 'a'.repeat(32);
  const initial = [
    { id: '1', dir: 'out', body: 'Request a visit here: https://app.example.test/book/abc?x=1&y=2.' },
    { id: '2', dir: 'in', body: 'See (http://example.com/info), and https://en.wikipedia.org/wiki/Foo_(bar)!' },
    { id: '3', dir: 'in', body: '<img src=x onerror="window.__xss=1"> javascript:alert(1) data:text/html,hi ftp://example.com https://' },
  ];
  let messages = initial.slice();
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'widgets.example.test') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><script src="/c/' + token + '.js"><\/script></body></html>' });
      if (url.pathname === '/c/' + token + '.js') return route.fulfill({ contentType: 'application/javascript', body: F.widgetScript(token, 'https://widgets.example.test', { name: 'Test Dental' }) });
      if (url.pathname === '/c/' + token + '/messages') {
        const since = url.searchParams.get('since');
        const start = since ? messages.findIndex((m) => m.id === since) + 1 : 0;
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ messages: messages.slice(start), cursor: messages[messages.length - 1].id, waiting: false }) });
      }
      return route.abort();
    });
    await page.addInitScript(([token, initial]) => {
      if (!localStorage.getItem('aidc-h-' + token)) localStorage.setItem('aidc-h-' + token, JSON.stringify(initial));
    }, [token, initial]);
    await page.goto('https://widgets.example.test/');
    const bubbles = page.locator('[data-aidentify-chat] .m');
    await bubbles.nth(2).waitFor({ state: 'attached' });

    const read = () => bubbles.evaluateAll((els) => els.map((e) => ({
      text: e.textContent,
      links: [...e.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel, decoration: getComputedStyle(a).textDecorationLine })),
      tags: [...e.children].map((c) => c.tagName),
    })));
    let got = await read();
    assert.deepEqual(got.map((m) => m.text), initial.map((m) => m.body));
    const link = (text) => ({ text, href: new URL(text).href, target: '_blank', rel: 'noopener noreferrer', decoration: 'underline' });
    assert.deepEqual(got[0].links, [link('https://app.example.test/book/abc?x=1&y=2')]);
    assert.deepEqual(got[1].links, [link('http://example.com/info'), link('https://en.wikipedia.org/wiki/Foo_(bar)')]);
    assert.deepEqual(got[2].links, []);
    assert.deepEqual(got[2].tags, []);

    const live = { id: '4', dir: 'out', body: 'Live reply:\nHTTPS://example.org/path?q=<script>window.__xss=1<\/script>' };
    messages.push(live);
    await page.waitForFunction(() => document.querySelector('[data-aidentify-chat]').shadowRoot.querySelectorAll('.m').length === 4, null, { timeout: 25000 });
    got = await read();
    assert.equal(got[3].text, live.body);
    assert.deepEqual(got[3].links, [link('HTTPS://example.org/path?q=')]);
    assert.deepEqual(got[3].tags, ['A']);

    await page.reload();
    await bubbles.nth(3).waitFor({ state: 'attached' });
    const restored = await read();
    assert.deepEqual(restored.map((m) => m.links), got.map((m) => m.links));
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
