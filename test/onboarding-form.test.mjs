// ONB-10: the owner page onboards with one scrollable form instead of the Chief chat. The page has no rules of its own (window.OBRules, the same
// file the server imports), saves with the same two calls the chat's last step made (/api/clinic/profile, then /api/clinic/role), and its
// "Fill in the rest for me" button asks POST /api/clinic/onboard/prefill, which reads and looks up but never saves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, ROOT } from './helpers.mjs';
import { prefill } from '../lib/onboarding-chat.js';
import '../lib/onboarding-rules.js';

const PW = 'Clinic-pass-123!';
const R = globalThis.OBRules;
const html = () => fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');

async function boot(env = {}) {
  const s = await startServer({ RATE_LIMIT: 'off', ...env });
  let n = 0;
  const account = async () => {
    const email = `owner${++n}@example.com`;
    const signed = await s.api('/api/auth/signup', { email, name: 'Dr Rao', password: PW });
    assert.equal(signed.status, 200, JSON.stringify(signed.d));
    return { email, tok: signed.d.token };
  };
  const row = (email) => Object.values(JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'kv.json'), 'utf8'))).find((x) => x && x.k === 'as_clinic:' + email);
  return { s, account, row };
}
// what the page sends for a fully answered form (see onbCheck in clinic.html)
const FULL = { biz: 'Smile Care', locations: ['Hyderabad', 'Secunderabad'], services: ['Root canal treatment', 'Scaling and cleaning'], audience: ['Families', 'Working professionals'], offers: ['10% off the first visit'],
  website: 'https://smilecare.example', phone: '9876543210', address: '12 Road No 3, Banjara Hills', hours: 'Mon to Sat, 9am to 7pm', about: 'A family dental clinic.', goal: 'More repeat customers', final: true, role: 'dental' };

test('the page is one form: sections, the same field names the server stores, radios for the website, a select for the industry, one button to finish', () => {
  const h = html();
  assert.match(h, /<form class="cb-card" data-act="onb-form"/);
  assert.match(h, /<select class="of-in" id="of-industry" name="industry">/); assert.match(h, /yn\('yes', 'Yes'\)/); assert.match(h, /yn\('no', 'No'\)/); assert.match(h, /type="radio" name="hasWeb"/);
  for (const k of ['biz', 'locations', 'web', 'services', 'offers', 'audience', 'phone', 'address', 'hours', 'about', 'goal', 'businessType']) assert.match(h, new RegExp(`of(Input|Area)\\('${k}'`), k + ' has a box');
  assert.match(h, /Go to my dashboard →/); assert.match(h, /Fill in the rest for me/);
  for (const sec of ['About your business', 'Your website', 'What you offer', 'How people reach you', 'One last thing']) assert.ok(h.includes(sec), sec);
  assert.match(h, /type="submit" data-of-go/);
  assert.match(h, /Prefer a setup call\?/); assert.match(h, /data-act="logout"/);
});

test('the page carries no field rule of its own: it calls OBRules, sends the same two saves the chat did, and asks the server to pre-fill', () => {
  const h = html();
  const block = h.slice(h.indexOf('// ---------- Onboarding: one scrollable form'), h.indexOf('function setupView()'));
  assert.ok(block.length > 3000);
  for (const call of ['R.bizName(', "R.list('location'", "R.list('services'", "R.list('audience'", "R.list('offers'", 'R.website(', 'R.phone10(', 'R.hours', 'R.about', 'R.goal', 'R.businessType(']) assert.ok(block.includes(call), call);
  assert.match(block, /api\('\/api\/clinic\/profile', payload\)/); assert.match(block, /api\('\/api\/clinic\/role'/); assert.match(block, /\/api\/clinic\/onboard\/prefill/);
  assert.doesNotMatch(block, /\/api\/clinic\/onboard'/, 'the chat endpoint is not used by the page any more');
  assert.doesNotMatch(block, /\/\^\[|new RegExp/, 'no rule written out in the page');
  assert.match(h, /<script src="\/onboarding-rules\.js"><\/script>/);
  // the answers survive a repaint, an expired session and a refresh; the sign-out and sign-up paths clear them
  assert.match(block, /sessionStorage\.setItem\(OB_KEY/); assert.match(h, /onbReset\(\); dropBot\(\)/);
  // every example and "customers/patients" word comes from the pack, never from a branch on the industry
  assert.doesNotMatch(block, /role === |industry === '(dental|marketing|realestate|aesthetic|coach|studio|home|institute)'/);
  // a reply with no "Skip": the server needs name, cities, services and customers to build the team
  assert.doesNotMatch(block, />Skip</);
});

test('the form\'s save: the two calls create the team, and every optional answer the form can send lands on the account', async () => {
  const { s, account, row } = await boot();
  try {
    const a = await account();
    const prof = await s.api('/api/clinic/profile', FULL, a.tok);
    assert.equal(prof.status, 200, JSON.stringify(prof.d));
    assert.equal((await s.api('/api/clinic', undefined, a.tok)).d.needsRole, true, 'no team until the industry is saved');
    const role = await s.api('/api/clinic/role', { role: 'dental' }, a.tok);
    assert.equal(role.status, 200, JSON.stringify(role.d));
    const c = (await s.api('/api/clinic', undefined, a.tok)).d;
    assert.equal(c.role, 'dental'); assert.equal(c.biz, 'Smile Care'); assert.ok(c.agents.length >= 6);
    assert.equal(c.profile.services, FULL.services.join(', ')); assert.equal(c.profile.audience, FULL.audience.join(', ')); assert.deepEqual(c.profile.locations, FULL.locations);
    assert.equal(c.profile.website, FULL.website); assert.equal(c.profile.address, FULL.address); assert.equal(c.profile.hours, FULL.hours);
    assert.equal(c.profile.about, FULL.about); assert.equal(c.profile.goal, FULL.goal); assert.equal(c.profile.offers[0].type, 'percent');
    assert.doesNotMatch(JSON.stringify(row(a.email)), /\\"ob\\":/, 'no chat draft is stored');
    // optional answers really are optional: only the five needed ones
    const b = await account();
    const min = { biz: 'Glow Studio', locations: ['Pune'], services: ['Haircut'], audience: ['Working women'], offers: [], final: true, role: 'studio' };
    assert.equal((await s.api('/api/clinic/profile', min, b.tok)).status, 200);
    assert.equal((await s.api('/api/clinic/role', { role: 'studio' }, b.tok)).status, 200);
  } finally { await s.stop(); }
});

test('a chat draft left by the old onboarding is gone once the form saves the team, so nothing stale is stored or shown', async () => {
  const { s, account, row } = await boot();
  try {
    const a = await account();
    await s.api('/api/clinic/onboard', { message: '' }, a.tok); await s.api('/api/clinic/onboard', { message: 'dental clinic' }, a.tok);
    assert.match(JSON.stringify(row(a.email)), /\\"ob\\":/, 'the old chat left a draft on the account');
    assert.equal((await s.api('/api/clinic/profile', FULL, a.tok)).status, 200);
    assert.equal((await s.api('/api/clinic/role', { role: 'dental' }, a.tok)).status, 200);
    assert.doesNotMatch(JSON.stringify(row(a.email)), /\\"ob\\":/); assert.doesNotMatch(JSON.stringify((await s.api('/api/clinic', undefined, a.tok)).d), /"ob":/);
  } finally { await s.stop(); }
});

test('the server refuses what the page should have caught, with the same messages the page shows under each box', async () => {
  const { s, account } = await boot();
  try {
    const a = await account();
    const put = (patch) => s.api('/api/clinic/profile', { ...FULL, ...patch }, a.tok);
    let r = await put({ services: [] }); assert.equal(r.status, 400); assert.equal(r.d.fields.services, R.MSG.serviceNone);
    r = await put({ biz: '12345' }); assert.equal(r.status, 400); assert.equal(r.d.fields.biz, R.MSG.biz);
    r = await put({ locations: [] }); assert.equal(r.status, 400); assert.ok(r.d.fields.locations);
    r = await put({ audience: [] }); assert.equal(r.status, 400); assert.equal(r.d.fields.audience, R.MSG.audienceNone);
    r = await put({ phone: '12345' }); assert.equal(r.status, 400); assert.ok(r.d.fields.phone);
    r = await put({ website: 'not a link' }); assert.equal(r.status, 400); assert.equal(r.d.fields.website, R.MSG.website);
    r = await put({ about: '<b>hi</b> there friend' }); assert.equal(r.status, 400); assert.equal(r.d.fields.about, R.MSG.about);
    assert.equal((await s.api('/api/clinic/role', { role: 'nonsense' }, a.tok)).status, 400);
    assert.equal((await put({})).status, 200, 'and the good answers still go through');
  } finally { await s.stop(); }
});

test('pre-fill: with lookups switched off it says so and saves nothing; a bad link is a 400 on the link box; an account that is already set up gets nothing', async () => {
  const { s, account, row } = await boot();
  try {
    const a = await account();
    const before = JSON.stringify(row(a.email) || null);
    let r = await s.api('/api/clinic/onboard/prefill', { website: 'www.smilecare.example', biz: 'Smile Care', city: 'Pune', industry: 'dental' }, a.tok);
    assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.off, true); assert.deepEqual(r.d.facts, {});
    assert.equal(JSON.stringify(row(a.email) || null), before, 'reading saves nothing');
    assert.equal((await s.api('/api/clinic/onboard/prefill', { website: 'www.smilecare.example' })).status, 401, 'signed-in owners only');
    assert.equal((await s.api('/api/clinic/onboard/prefill', undefined, a.tok)).status, 405, 'POST only');
    await s.api('/api/clinic/profile', FULL, a.tok); await s.api('/api/clinic/role', { role: 'dental' }, a.tok);
    r = await s.api('/api/clinic/onboard/prefill', { website: 'www.smilecare.example', biz: 'Smile Care' }, a.tok);
    assert.equal(r.status, 200); assert.equal(r.d.off, true);
  } finally { await s.stop(); }
  // switched on: a link to an internal address is refused by the public-address guard, so nothing is found, and nothing breaks
  const on = await boot({ ONB_ENRICH: '' });
  try {
    const a = await on.account();
    let r = await on.s.api('/api/clinic/onboard/prefill', { website: 'intranet.local', biz: 'Smile Care', city: 'Pune' }, a.tok);
    assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.off, false); assert.deepEqual(r.d.facts, {});
    r = await on.s.api('/api/clinic/onboard/prefill', { website: 'not a link' }, a.tok);
    assert.equal(r.status, 400); assert.equal(r.d.fields.web, R.MSG.website);
  } finally { await on.s.stop(); }
});

test('pre-fill, the lookup itself: the page leads on services, customers and the description, Google on phone, address and hours; a failing lookup is never fatal', async () => {
  const site = { ok: true, source: 'website', facts: { services: ['Root canal treatment', 'Teeth whitening'], audience: ['Families'], phone: '9876543210', about: 'Family dental clinic.' } };
  const g = { ok: true, facts: { address: '12 Road No 3, Pune', hours: 'Mon: 9-6', phone: '9000000001', rating: 4.7, ratings: 212, website: 'https://smilecare.example/' } };
  let seen;
  const io = { google: true, enrich: async (link, o) => { seen = [link, o]; return site; }, places: async () => g };
  const r = await prefill(io, { link: 'https://smilecare.example', biz: 'Smile Care', city: 'Pune', role: 'dental' });
  assert.deepEqual(seen, ['https://smilecare.example', { role: 'dental' }]);
  assert.deepEqual(r.facts.services, ['Root canal treatment', 'Teeth whitening']); assert.equal(r.sources.services, 'website');
  assert.equal(r.facts.address, '12 Road No 3, Pune'); assert.equal(r.sources.address, 'google'); assert.equal(r.facts.phone, '9000000001', 'Google leads on the phone number');
  assert.equal(r.facts.rating, undefined); assert.equal(r.facts.ratings, undefined, 'the form has no box for a rating');
  // each source only when it is there and has something to look up
  assert.deepEqual((await prefill({ google: false, places: async () => g }, { biz: 'Smile Care', city: 'Pune' })).facts, {}, 'no Google without the feature');
  assert.deepEqual((await prefill(io, { link: '', biz: '', city: '' })).sources.services, undefined, 'no link, no page read');
  for (const enrich of [async () => { throw new Error('boom'); }, () => { throw new Error('sync boom'); }, async () => ({ ok: false, reason: 'unreachable' }), undefined]) {
    assert.deepEqual((await prefill({ enrich }, { link: 'https://smilecare.example' })).facts, {});
  }
  assert.deepEqual(await prefill(undefined, {}), { facts: {}, sources: {} });
});
