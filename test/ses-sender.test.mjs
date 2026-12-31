// MAIL-6: an owner proves their address with a code, SES registers it, and only then is it their From.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fakeSMTP } from './mocks.mjs';
import { dnsApi, startSender, verifySender, senderStatus, senderDomain, removeSender, resolveSender } from '../lib/ses-sender.js';

const memStore = () => {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? { k, v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, raw: m };
};
const A = 'owner@alpha.example', B = 'owner@beta.example';
const identities = new Map(); // id -> verified
let smtp, api, dmarc = '', calls = [];
const saved = { ...process.env }, resolveTxt = dnsApi.resolveTxt;

before(async () => {
  smtp = await fakeSMTP();
  api = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const id = decodeURIComponent(req.url.split('/identities')[1].slice(1));
      calls.push({ method: req.method, id, auth: req.headers.authorization });
      const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json', ...(o.type ? { 'x-amzn-errortype': o.type } : {}) }); res.end(JSON.stringify(o)); };
      if (req.method === 'POST') { identities.set(JSON.parse(body).EmailIdentity, false); return send(200, {}); }
      if (req.method === 'DELETE') { identities.delete(id); return send(200, {}); }
      if (!identities.has(id)) return send(404, { type: 'NotFoundException', message: 'none' });
      send(200, { VerifiedForSendingStatus: identities.get(id), DkimAttributes: { Tokens: id.includes('@') ? [] : ['tok1', 'tok2', 'tok3'] } });
    });
  });
  await new Promise((ok) => api.listen(0, '127.0.0.1', ok));
  dnsApi.resolveTxt = async () => { if (!dmarc) throw Object.assign(new Error('none'), { code: 'ENOTFOUND' }); return [[dmarc]]; };
  Object.assign(process.env, { EMAIL_PROVIDER: 'ses', SES_SMTP_HOST: '127.0.0.1', SES_SMTP_PORT: String(smtp.port), SES_SMTP_USER: 'u', SES_SMTP_PASS: 'p', SES_FROM: 'no-reply@aidentify.example', SMTP_ALLOW_PRIVATE: 'on',
    SES_ACCESS_KEY_ID: 'AKIATEST', SES_SECRET_ACCESS_KEY: 'secret', SES_REGION: 'ap-south-1', SES_API_URL: 'http://127.0.0.1:' + api.address().port });
});
after(async () => { process.env = saved; dnsApi.resolveTxt = resolveTxt; api.close(); await smtp.close(); });

const code = () => /Your code is (\d{6})/.exec(smtp.mails.at(-1).data)[1];
const prove = async (st, email, address) => { await startSender(st, email, address); return verifySender(st, email, code()); };

test('a free address keeps the server address with replies to the owner; an unconfirmed own domain is blocked', async () => {
  const st = memStore();
  assert.deepEqual(await resolveSender(st, 'me@gmail.com'), { from: '', replyTo: 'me@gmail.com' });
  await assert.rejects(resolveSender(st, A), (e) => e.code === 'sender_needed' && /Confirm owner@alpha\.example/.test(e.message));
  await assert.rejects(startSender(st, A, 'me@yahoo.co.uk'), (e) => e.code === 'free_mail');
});

test('a wrong code does nothing; the right code registers the address, and it sends once AWS confirms it', async () => {
  const st = memStore(), from = 'hello@alpha.example';
  dmarc = '';
  await startSender(st, A, from);
  assert.deepEqual(smtp.mails.at(-1).to, [from]);
  const n = calls.length;
  await assert.rejects(verifySender(st, A, code() === '000000' ? '000001' : '000000'), (e) => e.code === 'bad_code');
  assert.equal(calls.length, n, 'nothing registered without the code');
  assert.equal((await verifySender(st, A, code())).stage, 'link');
  assert.match(calls.at(-1).auth, /^AWS4-HMAC-SHA256 Credential=AKIATEST\/\d{8}\/ap-south-1\/ses\/aws4_request/);
  await assert.rejects(resolveSender(st, A), /confirmation link/);
  identities.set(from, true);
  assert.equal((await senderStatus(st, A)).stage, 'ready');
  assert.deepEqual(await resolveSender(st, A), { from, replyTo: from });
});

test('an address SES already knows is still not usable by another account without its own code', async () => {
  const st = memStore();
  identities.set('hello@alpha.example', true);
  await startSender(st, B, 'hello@alpha.example');
  await assert.rejects(resolveSender(st, B), (e) => e.code === 'sender_needed');
});

test('a strict DMARC domain needs the DNS records', async () => {
  const st = memStore(), from = 'hi@strict.example';
  dmarc = 'v=DMARC1; p=reject';
  let v = await prove(st, A, from);
  identities.set(from, true);
  v = await senderStatus(st, A);
  assert.equal(v.stage, 'dns');
  assert.deepEqual(v.records[0], { type: 'CNAME', name: 'tok1._domainkey.strict.example', value: 'tok1.dkim.amazonses.com' });
  await assert.rejects(resolveSender(st, A), /DNS records/);
  identities.set('strict.example', true);
  assert.equal((await senderDomain(st, A)).stage, 'ready');
  assert.equal((await removeSender(st, A)).stage, 'none');
  await assert.rejects(resolveSender(st, A), (e) => e.code === 'sender_needed');
});

test('at most five codes an hour', async () => {
  const st = memStore();
  for (let i = 0; i < 5; i++) await startSender(st, A, 'x@alpha.example');
  await assert.rejects(startSender(st, A, 'x@alpha.example'), (e) => e.code === 'too_many');
});
