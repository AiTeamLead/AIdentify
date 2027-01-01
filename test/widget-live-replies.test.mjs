
// WIDGET-3: live replies. Visitors poll GET /c/<token>/messages for replies sent after their message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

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
