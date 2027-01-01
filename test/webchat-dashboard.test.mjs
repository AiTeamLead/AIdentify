// WEBCHAT-1: the main dashboard (clinic.html) has a Website chat screen that uses the front desk endpoints with the dashboard session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, ROOT } from './helpers.mjs';

const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');

test('clinic.html lists Website chat in the sidebar right after Funnels, with its own screen', () => {
  assert.match(html, /\['funnels', 'Funnels'\], \['webchat', 'Website chat'\]/);
  assert.match(html, /const SCREENS = \['webchat', /);
  assert.match(html, /webchat: webchatPage/);
  assert.match(html, /webchat: '<path /);
});

test('the Website chat screen calls the existing front desk endpoints and says replies are off by default', () => {
  const block = html.slice(html.indexOf('// WEBCHAT-1'), html.indexOf('function skillsPage() {'));
  assert.ok(block.length > 500, 'screen code is present');
  assert.match(block, /api\('\/api\/frontdesk'\)/);
  assert.match(block, /api\('\/api\/frontdesk\/widget', \{\}\)/);
  assert.match(block, /api\('\/api\/frontdesk', \{ enabled:/);
  assert.match(block, /Replies are off, which is the default/);
  assert.match(block, /waits in Approvals/);
  assert.doesNotMatch(block, /—/);
});

test('a dashboard session can read, create and configure the chat widget through /api/frontdesk', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const tok = (await s.api('/api/auth/signup', { email: 'wc@example.com', name: 'Owner', password: 'Tr1ckyHorse#Blue92' })).d.token;
    assert.equal((await fetch(s.base + '/api/frontdesk')).status, 401, 'signed out is refused');
    const before = await s.api('/api/frontdesk', undefined, tok);
    assert.equal(before.status, 200);
    assert.equal(before.d.desk.enabled, false, 'replies are off by default');
    assert.equal(before.d.desk.auto, 'needs_approval', 'approval first by default');
    assert.equal(before.d.widget, null);
    const made = await s.api('/api/frontdesk/widget', {}, tok);
    assert.equal(made.status, 200);
    const token = made.d.widget.token;
    assert.match(token, /^[a-f0-9]{32}$/);
    assert.ok(made.d.widget.embed.includes('/c/' + token + '.js'));
    const after = await s.api('/api/frontdesk', undefined, tok);
    assert.equal(after.d.widget.token, token);
    const js = await fetch(s.base + '/c/' + token + '.js');
    assert.equal(js.status, 200);
    assert.match(await js.text(), /aria-label/);
    const saved = await s.api('/api/frontdesk', { enabled: true, auto: 'needs_approval', faqs: [{ q: 'Hours?', a: '10 to 7' }] }, tok);
    assert.equal(saved.status, 200);
    const on = await s.api('/api/frontdesk', undefined, tok);
    assert.equal(on.d.desk.enabled, true);
    assert.equal(on.d.desk.auto, 'needs_approval');
    assert.equal(on.d.desk.limits.daily_cap, 20, 'limits left as they were');
    await s.api('/api/frontdesk', { enabled: false }, tok);
    assert.equal((await s.api('/api/frontdesk', undefined, tok)).d.desk.enabled, false);
  } finally { await s.stop(); }
});

test('the public embed draws a scoped launcher bubble and a compact app-styled panel', async () => {
  const s = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  try {
    const tok = (await s.api('/api/auth/signup', { email: 'wv2@example.com', name: 'Owner', password: 'Tr1ckyHorse#Blue92' })).d.token;
    await s.api('/api/clinic/profile', { biz: 'Local Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Local families'], final: true }, tok);
    const made = await s.api('/api/frontdesk/widget', {}, tok);
    const token = made.d.widget.token;
    assert.equal(made.d.widget.embed, '<script src="' + s.base + '/c/' + token + '.js" async></script>', 'embed snippet format unchanged');
    const js = await fetch(s.base + '/c/' + token + '.js');
    assert.equal(js.status, 200);
    const script = await js.text();
    const has = (x) => assert.ok(script.includes(x), 'script contains ' + x);
    has("attachShadow({mode:'open'})");
    has("aria-label','Open chat'");
    has("aria-label','Close chat'");
    has('.launch{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%');
    has('width:360px;height:520px');
    has('@media (max-width:480px)');
    has('.panel{inset:0');
    has('--bg:#FBF8EF');
    has('.w.dark{--bg:#151110');
    has('Plus Jakarta Sans');
    has('Powered by AIdentify');
    has('https://aidentify.site');
    has("'/c/'+t+'/message'");
    has('visitor:v');
    has('textContent');
    has('"name":"Local Dental"');
    assert.ok(!script.includes('width:300px;max-width:calc(100% - 32px)'), 'old always-open box is gone');
    new Function(script);
    const sent = await fetch(s.base + '/c/' + token + '/message', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text: 'Hello', visitor: 'visitorv2abc' }) });
    assert.equal(sent.status, 200);
    const d = await sent.json();
    assert.ok(Array.isArray(d.messages));
    assert.equal(d.messages.some((m) => m.dir === 'out'), false, 'replies stay off by default');
  } finally { await s.stop(); }
});

test('the Website chat screen describes the chat bubble', () => {
  assert.ok(html.includes('A small chat bubble sits in the bottom right corner of your website. Visitors tap it to open the chat.'));
  assert.ok(!html.includes('The chat appears in the bottom right corner'));
});
