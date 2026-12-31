// MAIL-5: AWS SES sends every email. A fake SMTP server stands in for SES; SNS messages are signed with a throwaway key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeSMTP } from './mocks.mjs';
import { sendEmail, sendSystemEmail, mailSenderId, SES_MSG_KEY, toHash } from '../lib/mailer.js';
import { outreachTick, classifySendError, renderEmail } from '../lib/outreach.js';
import { unsubscribeUrl, unsubscribeRoute, sesEvents, snsStringToSign } from '../lib/ses.js';
import { connectorCredentials, connectedList } from '../lib/connectors.js';

const memStore = () => {
  const m = new Map();
  const st = { get: async (k) => (m.has(k) ? { k, v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, update: async (k, fn) => { const v = fn(m.get(k) ?? null); if (v !== undefined) m.set(k, v); }, listPrefix: async (p) => [...m.entries()].filter(([k]) => k.startsWith(p)).map(([k, v]) => ({ k, v })), raw: m };
  return st;
};
const secret = async () => 'test-secret';
const A = 'owner@alpha.example', B = 'owner@beta.example', USER = 'AKIAmixedCASEuser';
const json = (st, k) => JSON.parse(st.raw.get(k));
const business = (st, email, biz, contactEmail) => st.put('as_clinic:' + email, JSON.stringify({ biz, profile: { contactEmail } }));
// these accounts are on a free address: mail leaves from SES_FROM (their own From is covered in ses-sender.test.mjs)
const free = async (st) => { for (const [e, to] of [[A, 'alpha@gmail.com'], [B, 'beta@gmail.com']]) await business(st, e, e === A ? 'Alpha Clinic' : 'Beta Homes', to); return st; };
const campaign = (st, email, id, addresses) => st.put(`as_outc:${email}:${id}`, JSON.stringify({ id, name: 'Push', subject: 'Hi {{business_name}}', body: 'Hello', channel: 'email', mailbox: 'gmail', status: 'running', startAt: 0, createdAt: 1, rows: addresses.map((e, i) => ({ n: i + 2, name: 'N', email: e, phone: '', status: 'pending', attempts: 0 })), audit: [] }));
let smtp;
const saved = { ...process.env };

before(async () => {
  smtp = await fakeSMTP();
  Object.assign(process.env, { EMAIL_PROVIDER: 'ses', SES_SMTP_HOST: '127.0.0.1', SES_SMTP_PORT: String(smtp.port), SES_SMTP_USER: USER, SES_SMTP_PASS: 'ses-pass', SES_FROM: 'no-reply@aidentify.example', SMTP_ALLOW_PRIVATE: 'on', APP_URL: 'https://app.example', SES_SNS_TOPIC_ARN: 'arn:aws:sns:ap-south-1:1:ses', OUTREACH_GAP_MS: '0', OUTREACH_BOUNCE_SCAN: 'off' });
});
after(async () => { process.env = saved; await smtp.close(); });

test('each business sends from the SES address, under its own name, with replies to itself', async () => {
  const st = memStore();
  await free(st);
  for (const email of [A, B]) await sendEmail({ st, email, secret, to: 'lead@buyer.example', subject: 'Hello', body: 'Hi.', ownOnly: true, senderId: 'gmail' });
  const [a, b] = smtp.mails.slice(-2);
  assert.match(a.from, /no-reply@aidentify\.example/);
  assert.match(a.data, /From: Alpha Clinic <no-reply@aidentify\.example>/);
  assert.match(a.data, /Reply-To: alpha@gmail\.com/);
  assert.match(b.data, /From: Beta Homes <no-reply@aidentify\.example>/);
  assert.match(b.data, /Reply-To: beta@gmail\.com/);
  assert.equal(await mailSenderId(st, A), 'ses');
});

test('missing SES settings give a clear error and nothing falls back to another mailbox', async () => {
  const pass = process.env.SES_SMTP_PASS, n = smtp.mails.length;
  delete process.env.SES_SMTP_PASS;
  try {
    await assert.rejects(sendEmail({ st: memStore(), email: A, secret, to: 'x@buyer.example', subject: 's', body: 'b' }), (e) => e.code === 'email_path' && /SES_SMTP_PASS/.test(e.message));
    await assert.rejects(sendSystemEmail({ to: 'x@buyer.example', subject: 's', body: 'b' }), /no_system_mail/);
  } finally { process.env.SES_SMTP_PASS = pass; }
  assert.equal(smtp.mails.length, n);
});

test('Gmail connected through Composio is ignored but not deleted', async () => {
  const st = memStore();
  await st.put('as_conn:' + A, JSON.stringify({ gmail: { at: 1, via: 'composio', t: 'x' }, slack: { at: 1, t: 'x' } }));
  assert.equal(await connectorCredentials(st, A, 'gmail', secret), null);
  assert.deepEqual((await connectedList(st, A)).map((c) => c.id), ['slack']);
  assert.ok(json(st, 'as_conn:' + A).gmail);
});

test('a campaign approved for Gmail goes through SES with an unsubscribe link; unsubscribing skips that address', async () => {
  const st = memStore();
  await free(st);
  await campaign(st, A, 'aaaaaaaaaaaa', ['one@buyer.example']);
  await outreachTick({ st, secret });
  const m = smtp.mails.at(-1);
  assert.deepEqual(m.to, ['one@buyer.example']);
  assert.match(m.data, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/);
  const row = json(st, `as_outc:${A}:aaaaaaaaaaaa`).rows[0];
  assert.equal(row.status, 'sent');
  assert.equal(json(st, SES_MSG_KEY(row.messageId)).email, A);

  const path = new URL(await unsubscribeUrl(secret, A, 'two@buyer.example')).pathname;
  await unsubscribeRoute({ method: 'GET', pathname: path, st, secret });
  assert.equal(st.raw.has('as_outopt:' + A), false, 'opening the link changes nothing');
  await unsubscribeRoute({ method: 'POST', pathname: path, st, secret });
  assert.deepEqual(json(st, 'as_outopt:' + A), ['two@buyer.example']);
  await campaign(st, A, 'bbbbbbbbbbbb', ['two@buyer.example']);
  const n = smtp.mails.length;
  await outreachTick({ st, secret });
  assert.equal(smtp.mails.length, n);
  assert.match((await unsubscribeRoute({ method: 'POST', pathname: path.slice(0, -4) + 'AAAA', st, secret })).__html, /not valid/);
  assert.match(renderEmail({ subject: 's', body: 'b' }, { email: 'a@b.example' }, 'X').body, /reply STOP/);
});

test('SES errors: speed limit waits, quota and unverified sender pause, unknown address is invalid', () => {
  assert.equal(classifySendError({ responseCode: 454, response: '454 Throttling failure: Maximum sending rate exceeded.' }).kind, 'wait');
  assert.equal(classifySendError({ responseCode: 454, response: '454 Throttling failure: Daily message quota exceeded.' }).kind, 'pause');
  assert.equal(classifySendError({ responseCode: 554, response: '554 Message rejected: Email address is not verified.' }).kind, 'pause');
  assert.equal(classifySendError({ responseCode: 550, command: 'RCPT TO', response: '550 User unknown' }).kind, 'invalid');
});

test('the daily limit is shared by all businesses', async () => {
  const st = await free(memStore());
  process.env.SES_MAX_PER_DAY = '1';
  try {
    await sendEmail({ st, email: A, secret, to: 'x@buyer.example', subject: 's', body: 'b' });
    await assert.rejects(sendEmail({ st, email: B, secret, to: 'y@buyer.example', subject: 's', body: 'b' }), (e) => e.code === 'ses_daily_cap');
  } finally { delete process.env.SES_MAX_PER_DAY; }
});

test('SNS events: only signed messages count, and only the sending business is updated', async () => {
  const st = memStore(), to = 'gone@buyer.example';
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const cert = async () => publicKey.export({ type: 'spki', format: 'pem' });
  const sent = (email, id) => st.put(`as_outc:${email}:${id}`, JSON.stringify({ id, rows: [{ n: 2, email: to, status: 'sent', sentAt: Date.now(), messageId: 'm1' }], audit: [] }));
  await sent(A, 'aaaaaaaaaaaa'); await sent(B, 'bbbbbbbbbbbb');
  await st.put(SES_MSG_KEY('m1'), JSON.stringify({ email: A, h: toHash(to) }));
  const signed = (event) => {
    const m = { Type: 'Notification', MessageId: '1', TopicArn: process.env.SES_SNS_TOPIC_ARN, Timestamp: 't', SignatureVersion: '2', SigningCertURL: 'https://sns.ap-south-1.amazonaws.com/c.pem', Message: JSON.stringify({ mail: { messageId: 'm1' }, ...event }) };
    m.Signature = crypto.sign('RSA-SHA256', Buffer.from(snsStringToSign(m)), privateKey).toString('base64');
    return m;
  };
  const bounce = { eventType: 'Bounce', bounce: { bounceType: 'Permanent', bouncedRecipients: [{ emailAddress: to }] } };
  const forged = { ...signed(bounce), Message: JSON.stringify({ eventType: 'Complaint', mail: { messageId: 'm1' } }) };
  await assert.rejects(sesEvents({ st, body: JSON.stringify(forged), cert }), /Bad signature/);
  await assert.rejects(sesEvents({ st, body: { ...signed(bounce), SigningCertURL: 'https://evil.example/c.pem' }, cert }), /Untrusted/);
  await assert.rejects(sesEvents({ st, body: { ...signed(bounce), TopicArn: 'arn:other' }, cert }), /topic/);
  await sesEvents({ st, body: JSON.stringify(signed(bounce)), cert });
  assert.equal(json(st, `as_outc:${A}:aaaaaaaaaaaa`).rows[0].status, 'invalid');
  assert.equal(json(st, `as_outc:${B}:bbbbbbbbbbbb`).rows[0].status, 'sent');
  await sesEvents({ st, body: signed({ eventType: 'Complaint', complaint: { complainedRecipients: [{ emailAddress: to }] } }), cert });
  assert.deepEqual(json(st, 'as_outopt:' + A), [to]);
  assert.equal(st.raw.has('as_outopt:' + B), false);
});

test('MAIL-7: a confirmed own address is the From, and an approval for another address pauses', async () => {
  const st = memStore();
  await business(st, A, 'Alpha Clinic', '');
  await assert.rejects(sendEmail({ st, email: A, secret, to: 'x@buyer.example', subject: 's', body: 'b' }), (e) => e.code === 'sender_needed');
  await st.put('as_sender:' + A, JSON.stringify({ address: 'hello@alpha.example', proven: true, ready: true }));
  await sendEmail({ st, email: A, secret, to: 'x@buyer.example', subject: 's', body: 'b' });
  assert.match(smtp.mails.at(-1).data, /From: Alpha Clinic <hello@alpha\.example>/);
  await campaign(st, A, 'cccccccccccc', ['three@buyer.example']);
  const c = json(st, `as_outc:${A}:cccccccccccc`); c.mailbox = 'ses'; c.from = 'old@alpha.example';
  await st.put(`as_outc:${A}:cccccccccccc`, JSON.stringify(c));
  const n = smtp.mails.length;
  await outreachTick({ st, secret });
  assert.equal(smtp.mails.length, n);
  assert.equal(json(st, `as_outc:${A}:cccccccccccc`).status, 'paused');
});

test('MAIL-8: a CRM contact marked do-not-contact gets no campaign email', async () => {
  const st = await free(memStore());
  const c = json(st, 'as_clinic:' + A); c.leads = [{ email: 'No@buyer.example', optOut: true }];
  await st.put('as_clinic:' + A, JSON.stringify(c));
  await st.put('as_data:' + A, JSON.stringify({ agents: [{ db: { lead: [{ email: 'never@buyer.example', consent: 'Opted out' }] } }] }));
  await campaign(st, A, 'dddddddddddd', ['no@buyer.example', 'never@buyer.example', 'yes@buyer.example']);
  const n = smtp.mails.length;
  await outreachTick({ st, secret });
  assert.deepEqual(smtp.mails.slice(n).map((m) => m.to[0]), ['yes@buyer.example']);
});
