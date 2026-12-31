// FUN-1: a published funnel puts the person who fills it in into that owner's CRM, and nobody else's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

const PW = 'Tr1ckyHorse#Blue92';
let srv, tok, other, funnel;
const ok = async (p, body, token = tok) => { const r = await srv.api(p, body, token); assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.d)); return r.d; };
const signup = async (email) => {
  const token = (await srv.api('/api/auth/signup', { email, name: 'Owner', password: PW })).d.token;
  await ok('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, token);
  await ok('/api/clinic/role', { role: 'marketing' }, token);
  return token;
};
const page = async (path) => { const r = await fetch(srv.base + path); return { status: r.status, html: await r.text() }; };
const send = async (code, fields) => { const r = await fetch(srv.base + '/f/' + code, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }); return { status: r.status, html: await r.text() }; };

test.before(async () => {
  srv = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off' });
  tok = await signup('fun-a@example.com');
  other = await signup('fun-b@example.com');
});
test.after(async () => { await srv?.stop(); });

test('a draft is not public; publishing makes it public; unpublishing hides it', async () => {
  funnel = (await ok('/api/funnels/create', { type: 'offer', headline: 'Free <audit>' })).funnel;
  assert.equal((await page('/f/' + funnel.code)).status, 404);
  await ok('/api/funnels/publish', { id: funnel.id });
  const p = await page('/f/' + funnel.code);
  assert.equal(p.status, 200);
  assert.ok(p.html.includes('Free &lt;audit&gt;') && !p.html.includes('<audit>'), 'words are escaped');
  await ok('/api/funnels/unpublish', { id: funnel.id });
  assert.equal((await page('/f/' + funnel.code)).status, 404);
  await ok('/api/funnels/publish', { id: funnel.id });
});

test('a filled form becomes a CRM enquiry with the funnel and consent, and is counted', async () => {
  const r = await send(funnel.code, { name: 'Asha Rao', phone: '98765 43210', email: 'asha@example.com', consent: 'yes', campaign: 'plan1', v: 'A' });
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-done'));
  const c = await ok('/api/clinic');
  const e = c.enquiries.find((x) => x.name === 'Asha Rao');
  assert.equal(e.funnel, funnel.code);
  assert.equal(e.campaign, 'plan1');
  const row = (await ok('/api/funnels')).funnels[0];
  assert.equal(row.stats.leads, 1);
  assert.ok(row.stats.views >= 1);
});

test('the hidden robot field saves nothing, and another account cannot touch the funnel', async () => {
  await send(funnel.code, { name: 'Bot', phone: '98765 43211', website_url: 'spam' });
  assert.ok(!(await ok('/api/clinic')).enquiries.some((x) => x.name === 'Bot'));
  assert.equal((await ok('/api/funnels', undefined, other)).funnels.length, 0);
  assert.equal((await srv.api('/api/funnels/delete', { id: funnel.id }, other)).status, 404);
});

test('bad addresses are refused and the embed script is served', async () => {
  assert.equal((await srv.api('/api/funnels/save', { id: funnel.id, changes: { returnUrl: 'javascript:alert(1)' } }, tok)).status, 400);
  assert.equal((await srv.api('/api/funnels/save', { id: funnel.id, changes: { payment: { link: 'http://pay.example.com' } } }, tok)).status, 400);
  assert.ok((await page('/funnel.js')).html.includes('data-funnel'));
});
