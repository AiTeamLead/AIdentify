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
