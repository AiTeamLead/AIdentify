// ONB-7.2: Chief asks the onboarding questions, the owner types the answers. The server drives the order (no AI needed),
// every answer goes through OBRules, and the account ends up exactly as the old form left it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, ROOT } from './helpers.mjs';
import { turn } from '../lib/onboarding-chat.js';
import '../lib/onboarding-rules.js';

const PW = 'Clinic-pass-123!';
const R = globalThis.OBRules;
const text = (r) => (r.d.say || []).join('\n');

async function boot(env = {}) {
  const s = await startServer({ RATE_LIMIT: 'off', ...env });
  let n = 0;
  const account = async (email = `owner${++n}@example.com`) => {
    const signed = await s.api('/api/auth/signup', { email, name: 'Dr Rao', password: PW });
    assert.equal(signed.status, 200, JSON.stringify(signed.d));
    return { email, tok: signed.d.token };
  };
  const say = (tok, message, pack) => s.api('/api/clinic/onboard', { message, ...(pack ? { pack } : {}) }, tok);
  const row = (email) => Object.values(JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'kv.json'), 'utf8'))).find((x) => x && x.k === 'as_clinic:' + email);
  return { s, account, say, row };
}
async function run(say, tok, lines) { let r; for (const l of lines) { r = await say(tok, l); assert.equal(r.status, 200, l + ' -> ' + JSON.stringify(r.d)); } return r; }

test('a whole conversation with no AI key at all (keyyy on the server) creates the team the same way the old form did', async () => {
  const { s, account, say, row } = await boot({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'keyyy' });
  try {
    const a = await account();
    const first = await say(a.tok, '');
    assert.equal(first.status, 200, JSON.stringify(first.d));
    assert.equal(first.d.done, false); assert.equal(first.d.step, 'role');
    assert.match(text(first), /Chief/); assert.match(text(first), /what kind of business/i);
    const r = await run(say, a.tok, ['I run a dental clinic', 'Smile Care', 'Hyderabad, Secunderabad', 'skip', 'Root canal treatment, Scaling and cleaning', 'Families, Working professionals', 'skip']);
    assert.equal(r.d.step, 'confirm'); assert.match(text(r), /Smile Care/); assert.match(text(r), /Root canal treatment/);
    const done = await say(a.tok, 'yes');
    assert.equal(done.status, 200, JSON.stringify(done.d));
    assert.equal(done.d.done, true);
    assert.equal(done.d.clinic.role, 'dental'); assert.equal(done.d.clinic.biz, 'Smile Care');
    // the stored account is the same as the old two-call flow with the same answers
    const b = await account();
    const old = { biz: 'Smile Care', locations: ['Hyderabad', 'Secunderabad'], services: ['Root canal treatment', 'Scaling and cleaning'], audience: ['Families', 'Working professionals'], offers: [], final: true, role: 'dental' };
    assert.equal((await s.api('/api/clinic/profile', old, b.tok)).status, 200);
    assert.equal((await s.api('/api/clinic/role', { role: 'dental' }, b.tok)).status, 200);
    const A = (await s.api('/api/clinic', undefined, a.tok)).d, B = (await s.api('/api/clinic', undefined, b.tok)).d;
    for (const k of ['role', 'biz', 'city', 'roleTitle']) assert.deepEqual(A[k], B[k], k);
    for (const k of ['services', 'audience', 'offer', 'offers', 'locations', 'businessType']) assert.deepEqual(A.profile[k], B.profile[k], 'profile.' + k);
    assert.equal(A.agents.length, B.agents.length);
    // the draft is gone and never reaches the page
    assert.doesNotMatch(JSON.stringify(A), /"ob":/); assert.doesNotMatch(JSON.stringify(row(a.email)), /\\"ob\\":/);
  } finally { await s.stop(); }
});

test('bad answers: Chief says what is wrong with the same words the old form used, and asks again at the same step', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic']);
    let r = await say(a.tok, '12345'); assert.equal(r.d.step, 'biz'); assert.ok(text(r).includes(R.MSG.biz));
    r = await say(a.tok, 'owner@gmail.com'); assert.equal(r.d.step, 'biz'); assert.ok(text(r).includes(R.MSG.biz));
    r = await say(a.tok, 'Smile Care'); assert.equal(r.d.step, 'locations');
    r = await say(a.tok, 'Hyderabad 500081'); assert.equal(r.d.step, 'locations'); assert.ok(text(r).includes(R.MSG.location));
    r = await say(a.tok, 'Qwxzt'); assert.equal(r.d.step, 'locations');
    r = await say(a.tok, 'Hyderabad'); assert.equal(r.d.step, 'web');
    r = await say(a.tok, 'skip'); assert.equal(r.d.step, 'services');
    r = await say(a.tok, 'asdf'); assert.equal(r.d.step, 'services'); assert.ok(text(r).includes(R.MSG.nonsense));
    r = await say(a.tok, 'Facial, Haircut'); assert.equal(r.d.step, 'services'); assert.match(text(r), /doesn’t fit a dental clinic/);
    r = await say(a.tok, Array.from({ length: 25 }, (_, i) => 'Service ' + 'abcdefghijklmnopqrstuvwxy'[i]).join(', ')); assert.equal(r.d.step, 'services'); assert.ok(text(r).includes(R.MSG.serviceMax));
    r = await say(a.tok, 'Check-up'); assert.equal(r.d.step, 'audience');
    r = await say(a.tok, '555'); assert.equal(r.d.step, 'audience');
  } finally { await s.stop(); }
});

test('lists: services and customers keep "and" inside an item; places split on "and" and "&"', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'salon', 'Glow Studio']);
    let r = await say(a.tok, 'Hyderabad and Secunderabad & Pune'); assert.equal(r.d.step, 'web'); assert.match(text(r), /Hyderabad, Secunderabad, Pune/);
    r = await say(a.tok, 'skip'); assert.equal(r.d.step, 'services');
    r = await say(a.tok, 'Manicure and pedicure, Haircut'); assert.equal(r.d.step, 'audience');
    r = await say(a.tok, 'Brides and grooms, Working professionals'); assert.equal(r.d.step, 'goal'); r = await say(a.tok, 'skip'); assert.equal(r.d.step, 'confirm');
    assert.match(text(r), /Manicure and pedicure, Haircut/); assert.match(text(r), /Brides and grooms, Working professionals/);
    assert.match(text(r), /Where: Hyderabad, Secunderabad, Pune/);
    // lead-in words are tolerated
    const b = await account();
    await run(say, b.tok, ['', 'salon', 'my business is called Glow Studio']);
    r = await say(b.tok, 'we work in Hyderabad'); assert.equal(r.d.step, 'web'); assert.match(text(r), /Got it: Hyderabad\./);
    await say(b.tok, 'skip');
    r = await say(b.tok, 'we offer Haircut, Facial'); assert.equal(r.d.step, 'audience'); assert.doesNotMatch(text(r), /services? noted|Good to know/, 'no filler ack: the answer is already on screen'); assert.match(text(r), /best .*\?/i, 'straight to the next question');
  } finally { await s.stop(); }
});

test('resume: closing the page and signing in again (a new session) asks the same question with the earlier answers kept', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'real estate agency', 'Prime Homes', 'Pune']);
    const login = await s.api('/api/auth/login', { email: a.email, password: PW });
    assert.equal(login.status, 200);
    const back = await say(login.d.token, '');
    assert.equal(back.d.step, 'web'); assert.match(text(back), /Welcome back/); assert.match(text(back), /website or Instagram/i);
    const r = await run(say, login.d.token, ['skip', 'Site visits, Resale', 'Home buyers', 'skip']);
    assert.equal(r.d.step, 'confirm'); assert.match(text(r), /Prime Homes/); assert.match(text(r), /Pune/);
    const GET = await s.api('/api/clinic/onboard', undefined, login.d.token);
    assert.equal(GET.status, 200); assert.equal(GET.d.step, 'confirm');
  } finally { await s.stop(); }
});

test('a page opened on an industry URL asks "You came in through our … page. Is that the kind of business you run?" first; "yes" accepts it, anything else is read as the real answer', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    let r = await say(a.tok, '', 'dental');
    assert.match(text(r), /You came in through our dental clinic page/); assert.doesNotMatch(text(r), /Are you running/);
    r = await say(a.tok, 'yes'); assert.equal(r.d.step, 'biz'); assert.match(text(r), /dental clinic/i);
    const b = await account();
    await say(b.tok, '', 'dental');
    r = await say(b.tok, 'we run a digital marketing agency'); assert.equal(r.d.step, 'biz'); assert.match(text(r), /digital marketing agency/i);
    await run(say, b.tok, ['Reach Co', 'Pune', 'skip', 'SEO, Google Ads', 'Startups and founders', 'skip']);
    const done = await say(b.tok, 'yes');
    assert.equal(done.d.clinic.role, 'marketing', 'what they typed wins over the URL');
  } finally { await s.stop(); }
});

test('an industry that is not in the list becomes "other" with what the owner typed, and Chief suggests from that kit', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await say(a.tok, '');
    let r = await say(a.tok, 'bakery'); assert.equal(r.d.step, 'biz'); assert.match(text(r), /bakery/i);
    await run(say, a.tok, ['Sweet Tooth', 'Pune', 'skip']);
    r = await say(a.tok, ''); assert.match(text(r), /Birthday cakes/, 'the bakery kit gives the examples');
    await run(say, a.tok, ['Birthday cakes, Cupcakes', 'Families', 'skip']);
    const done = await say(a.tok, 'yes');
    assert.equal(done.status, 200, JSON.stringify(done.d));
    assert.equal(done.d.clinic.role, 'other'); assert.equal(done.d.clinic.profile.businessType, 'bakery');
    // nonsense or "yes" is never taken as a kind of business
    const b = await account();
    await say(b.tok, '');
    r = await say(b.tok, 'asdf'); assert.equal(r.d.step, 'type');
    r = await say(b.tok, 'yes'); assert.equal(r.d.step, 'type');
    r = await say(b.tok, 'something else'); assert.equal(r.d.step, 'type');
    r = await say(b.tok, 'pet clinic'); assert.equal(r.d.step, 'biz');
  } finally { await s.stop(); }
});

test('words pick the industry from the shared word tables; a weak or tied match is confirmed, never assumed', async () => {
  const pick = async (t) => { const r = await turn({ step: 'role', hint: '' }, t, {}); return { step: r.ob.step, role: r.ob.role, ambig: r.ob.ambig }; };
  for (const [t, role] of [['dentist', 'dental'], ['I run a gym', 'studio'], ['interior designer', 'home'], ['digital marketing agency', 'marketing'], ['we are real estate brokers', 'realestate'], ['skin clinic', 'aesthetic'], ['JEE coaching classes', 'institute']]) {
    const g = await pick(t);
    assert.ok((g.step === 'biz' && g.role === role) || (g.step === 'role2' && (g.ambig || []).includes(role)), t + ' -> ' + JSON.stringify(g));
  }
  const unclear = await pick('hmm not sure'); assert.notEqual(unclear.step, 'biz', 'an unclear answer is not turned into an industry');
});

test('back, start over, change …, and "change industry" keep what still fits', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic', 'Smile Care', 'Hyderabad']);
    let r = await say(a.tok, 'back'); assert.equal(r.d.step, 'locations');
    r = await say(a.tok, 'Pune'); assert.equal(r.d.step, 'web');
    await run(say, a.tok, ['skip', 'Check-up, Fillings', 'Families']);
    r = await say(a.tok, 'change cities'); assert.equal(r.d.step, 'locations');
    r = await say(a.tok, 'Mumbai'); assert.equal(r.d.step, 'confirm', 'a change goes straight back to the brief'); assert.match(text(r), /Where: Mumbai/);
    r = await say(a.tok, 'change industry'); assert.equal(r.d.step, 'role');
    r = await say(a.tok, 'marketing agency'); assert.equal(r.d.step, 'services', 'dental services do not fit an agency, so Chief asks for them again');
    assert.match(text(r), /do not fit/i);
    r = await say(a.tok, 'SEO, Google Ads'); assert.equal(r.d.step, 'confirm'); assert.match(text(r), /SEO, Google Ads/); assert.match(text(r), /Smile Care/);
    r = await say(a.tok, 'start over'); assert.equal(r.d.step, 'role');
    r = await say(a.tok, ''); assert.match(text(r), /what kind of business/i);
    const GET = await s.api('/api/clinic', undefined, a.tok); assert.equal(GET.d.needsRole, true, 'nothing was created by a restart');
  } finally { await s.stop(); }
});

test('after the team exists the route answers "done" and never throws, messages are capped, and only signed-in accounts can talk to Chief', async () => {
  const { s, account, say } = await boot();
  try {
    assert.equal((await s.api('/api/clinic/onboard', { message: 'hi' })).status, 401);
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic', 'Smile Care', 'Pune', 'skip', 'Check-up', 'Families', 'skip', 'yes']);
    const again = await say(a.tok, 'anything');
    assert.equal(again.status, 200, JSON.stringify(again.d)); assert.equal(again.d.done, true); assert.ok(again.d.clinic.role);
    const g = await s.api('/api/clinic/onboard', undefined, a.tok); assert.equal(g.status, 200); assert.equal(g.d.done, true);
    const b = await account();
    assert.equal((await say(b.tok, 'x'.repeat(2500))).status, 400);
    await say(b.tok, '');
    const long = await say(b.tok, 'dental clinic ' + 'very long '.repeat(80));
    assert.equal(long.status, 200, JSON.stringify(long.d));
  } finally { await s.stop(); }
});

test('the page asks nothing itself: a chat box that talks to /api/clinic/onboard, with no option widgets, no key step and no client-side draft (ONB-7.3)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');
  assert.match(html, /\/api\/clinic\/onboard/);
  assert.match(html, /data-act="onboard"/);
  assert.match(html, /role="log"/, 'the conversation is a live region for screen readers');
  assert.match(html, /aria-label="Your answer"/);
  // nothing to click or pick: no cards, chips, tag boxes, city list, step buttons or radio groups for the industry
  assert.doesNotMatch(html, /ob-cards|ob-chip|ob-tag|ob-loc|ob-step|data-ob=|name="role"/);
  // no AI key anywhere in the owner page, and the old browser-side draft is gone
  assert.doesNotMatch(html, /aaas_ob_draft|Connect your AI|aiKeyFields|Use your own AI key/);
  // the page carries no question order and no field list of its own
  assert.doesNotMatch(html, /obSteps|obCheck|obPayload|obNext/);
  // Back, Start over and the setup-call and sign-out links remain
  assert.match(html, /data-cb="back"/); assert.match(html, /data-cb="restart"/);
  assert.match(html, /Prefer a setup call\?/);
});

test('the onboarding chat is polished and paced: one soft bubble per Chief turn, a brand-tinted owner pill, a rounded composer, lines revealed one at a time, a smooth finish (UI-ONB-CHAT)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');
  const css = html.slice(html.indexOf('/* ---------- onboarding: Chief asks'), html.indexOf('@media (prefers-reduced-motion:reduce) { .cb-enter'));
  assert.ok(css.length > 500, 'the onboarding style block is there');
  // composer: one rounded field holding the input and an icon-only Send that still carries its name, dimmed until there is text
  assert.match(html, /class="cb-comp"/);
  assert.match(html, /class="cb-send" type="submit" aria-label="Send"/);
  assert.match(html, /send\.disabled = !!\(cb\.busy \|\| cb\.done \|\| !cb\.draft\.trim\(\)\)/, 'Send wakes up as the owner types, without a repaint');
  assert.match(css, /\.cb-comp:focus-within \{[^}]*box-shadow/, 'one focus ring, drawn on the composer');
  assert.match(css, /\.cb-in:focus[^{]*\{[^}]*box-shadow:none/, 'the global input:focus ring must not draw a second one inside the composer');
  // Chief: one bubble per turn (not one slab per line); the owner: a tinted pill, never the solid primary
  assert.match(html, /class="cb-turn\$\{fresh/); assert.match(html, /class="cb-bub\$\{/);
  assert.match(css, /\.cb-me \{[^}]*color-mix\(in srgb, var\(--primary\) 14%/);
  assert.doesNotMatch(css, /\.cb-me \{[^}]*background:var\(--primary\)/);
  // paced reveal, skip, smooth finish, and everything that moves is switched off for people who ask for less motion
  assert.match(html, /function cbLeave\(/); assert.match(html, /cb-leave/); assert.match(html, /me\.skip = \(\) =>/);
  assert.match(html, /cbCalm\(\)/); assert.match(html, /@media \(prefers-reduced-motion:reduce\) \{ \.cb-enter \.cb-card/);
  // the shortcut row eases open and shut, and is not focusable while shut
  assert.match(css, /\.cb-chips\.open \{ grid-template-rows:1fr/); assert.match(html, /chips\.inert = !has/);
  // the old overrides further down the sheet are gone, so the block above is the single source for .cb-*
  assert.doesNotMatch(html, /\/\* onboarding chat \*\/\r?\n\.cb-bar/);
  assert.doesNotMatch(html, /\.chief input, \.chat input, \.cb-in \{ font-size:var\(--fs-lg\)/);
  // the hooks the script and the other tests rely on are untouched
  assert.match(html, /id="cbIn"/); assert.match(html, /data-act="onboard"/); assert.match(html, /cb\.replies = Array\.isArray\(r\.replies\)/);
});

test('Chief keeps it short: a two-line hello, one quiet hint per question, no filler thank-yous (UI-ONB-CHAT)', async () => {
  const { STEPS, ask, SAY, OPTIONAL } = await import('../lib/onboarding-script.js');
  const L = { title: 'dental clinic', who: 'patients', place: 'clinic', services: ['Check-up', 'Scaling and cleaning', 'Root canal treatment', 'Fillings'], audience: ['Families', 'Working professionals', 'Kids', 'Seniors'], offers: ['Free consultation'] };
  const hello = SAY.intro();
  assert.equal(hello.length, 2, 'a greeting and one sentence');
  assert.ok(hello.join(' ').length < 170, 'the hello fits on two short lines: ' + hello.join(' ').length);
  assert.match(hello.join(' '), /Chief/); assert.match(hello.join(' '), /website or Instagram/);
  assert.doesNotMatch(hello.join(' '), /“back”|“skip”|two minutes/, 'Back is a button, Skip is a chip and the header says how long it takes');
  for (const id of STEPS.filter((x) => x !== 'confirm' && x !== 'found')) {
    const [q, hint] = ask(id, { role: 'dental', g: 1 }, L);
    assert.match(q, /\?$/, id); assert.ok(q.length <= 80, id + ' question: ' + q.length);
    assert.ok(hint.length > 20 && hint.length <= 100, id + ' hint: ' + hint.length + ' ' + hint);
  }
  for (const id of OPTIONAL) assert.match(ask(id, { g: 0 }, L).join(' '), /skip/i, id);
  for (const gone of ['biz', 'services', 'audience', 'goal', 'goalSkip']) assert.equal(SAY[gone], undefined, 'no filler ack: ' + gone);
});

test('an answer typed as the very first message (the opening request never arrived) is read as an answer, not answered with the greeting', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    const r = await say(a.tok, 'we run a dental clinic');
    assert.equal(r.status, 200, JSON.stringify(r.d));
    assert.equal(r.d.step, 'biz'); assert.match(text(r), /dental clinic/i);
    const b = await account();
    const g = await say(b.tok, '12345');
    assert.equal(g.d.step, 'type', 'a number is not a kind of business'); assert.match(text(g), /could not tell what kind of business/i);
  } finally { await s.stop(); }
});

// ---------- ONB-9.3: the link is read, Chief shows what it found, the owner confirms ----------
// The step machine is driven directly with stub lookups, so these never touch the network.
async function drive(io, lines, ob = null) {
  let r;
  for (const l of lines) { r = await turn(ob, l, io); ob = r.ob; }
  return r;
}
const say9 = (r) => r.say.join('\n');
const SITE_FACTS = { ok: true, source: 'website', facts: { services: ['Root canal treatment', 'Teeth whitening'], audience: ['Families'], phone: '9876543210', about: 'Family dental clinic.' } };
const HEAD = ['', 'dental clinic', 'Smile Care', 'Pune'];

test('a link that can be read shows a card with the source on each line; "yes" fills services and customers, so only the goal is left to ask', async () => {
  const io = { enrich: async () => SITE_FACTS, google: false };
  let r = await drive(io, [...HEAD, 'www.smilecare.example']);
  assert.equal(r.ob.step, 'found'); assert.deepEqual(r.progress, { n: 4, of: 7 }, 'the card belongs to the link question');
  assert.match(say9(r), /Services: Root canal treatment, Teeth whitening \(from your website\)/); assert.match(say9(r), /Phone: \+91 9876543210 \(from your website\)/);
  r = await turn(r.ob, 'huh?', io); assert.equal(r.ob.step, 'found', 'anything else asks again');
  r = await turn(r.ob, 'yes', io);
  assert.equal(r.ob.step, 'goal', 'services and customers were read, so they are not asked again'); assert.deepEqual(r.ob.services, ['Root canal treatment', 'Teeth whitening']); assert.equal(r.ob.phone, '9876543210');
  assert.equal(r.ob.web, 'https://www.smilecare.example');
  r = await turn(r.ob, 'more repeat patients', io); assert.equal(r.ob.step, 'confirm'); assert.match(say9(r), /Goal: more repeat patients/); assert.match(say9(r), /Website: https:\/\/www\.smilecare\.example/);
  let got; r = await turn(r.ob, 'yes', { ...io, finish: async (a) => { got = a; return { clinic: {} }; } });
  assert.equal(r.done, true); assert.equal(got.goal, 'more repeat patients'); assert.equal(got.phone, '9876543210'); assert.equal(got.about, 'Family dental clinic.'); assert.deepEqual(got.audience, ['Families']);
});

test('a bonus fact the server refuses (address, hours, about) is dropped and the rest is saved: the owner is never stuck at "yes"', async () => {
  const facts = { ...SITE_FACTS, facts: { ...SITE_FACTS.facts, about: '✨💅', hours: 'Mon-Sat 9-6', address: '12 Road No 3, Pune' } };
  let r = await drive({ enrich: async () => facts }, [...HEAD, 'www.smilecare.example', 'yes', 'skip']);
  assert.equal(r.ob.step, 'confirm');
  // a finish() that behaves like the server: it runs the same rules and throws the same kind of error
  let calls = 0, saved;
  const finish = async (a) => {
    calls++;
    const bad = {};
    if (a.about && !R.about(a.about).ok) bad.about = R.MSG.about;
    if (Object.keys(bad).length) { const e = new Error(R.MSG.about); e.extra = { fields: bad }; throw e; }
    saved = a; return { clinic: {} };
  };
  r = await turn(r.ob, 'yes', { finish });
  assert.equal(r.done, true, JSON.stringify(r.say)); assert.equal(calls, 2, 'one refusal, one clean save');
  assert.equal(saved.about, ''); assert.equal(saved.hours, 'Mon-Sat 9-6'); assert.equal(saved.address, '12 Road No 3, Pune'); assert.deepEqual(saved.services, ['Root canal treatment', 'Teeth whitening']);
  // a required field the server refuses still sends the owner back to that question
  const refuse = async () => { const e = new Error('Add at least one service.'); e.extra = { fields: { services: 'Add at least one service.' } }; throw e; };
  r = await drive({ enrich: async () => SITE_FACTS }, [...HEAD, 'www.smilecare.example', 'yes', 'skip']);
  r = await turn(r.ob, 'yes', { finish: refuse }); assert.equal(r.ob.step, 'services'); assert.equal(r.ob.returnTo, 'confirm');
});

test('"no" ignores what was read and asks the usual questions; a link that fails to read never blocks onboarding', async () => {
  const ok = { enrich: async () => SITE_FACTS };
  let r = await drive(ok, [...HEAD, 'www.smilecare.example', 'no']);
  assert.equal(r.ob.step, 'services'); assert.equal(r.ob.services, undefined); assert.equal(r.ob.phone, undefined); assert.match(say9(r), /ignore that/);
  for (const enrich of [async () => { throw new Error('boom'); }, async () => ({ ok: false, reason: 'unreachable' }), () => { throw new Error('sync boom'); }, undefined]) {
    r = await drive({ enrich }, [...HEAD, 'www.smilecare.example']);
    assert.equal(r.ob.step, 'services'); assert.match(say9(r), /ask you the details/); assert.equal(r.ob.web, 'https://www.smilecare.example', 'the link is still kept');
  }
});

test('Google: offered only when the server has it; it adds address, hours and rating; the page leads on services; typed answers are never overwritten', async () => {
  const places = async (biz, city) => ({ ok: true, facts: { address: '12 Road No 3, Pune', hours: 'Mon: 9-6', phone: '9000000001', rating: 4.7, ratings: 212, website: 'https://smilecare.example/' }, seen: [biz, city] });
  let seen; const p = async (b, c) => { seen = [b, c]; return places(b, c); };
  let r = await drive({ google: false, places: p }, [...HEAD, 'google']);
  assert.equal(r.ob.step, 'web'); assert.match(say9(r), /can’t look you up on Google/); assert.equal(seen, undefined, 'no lookup without the feature');
  r = await drive({ google: true, places: p, enrich: async () => SITE_FACTS }, [...HEAD, 'google']);
  assert.deepEqual(seen, ['Smile Care', 'Pune'], 'looked up by name and first city');
  assert.equal(r.ob.step, 'found'); assert.match(say9(r), /Address: 12 Road No 3, Pune \(from Google\)/); assert.match(say9(r), /Google rating: 4\.7 \(212 reviews\)/);
  assert.equal(r.ob.web, 'https://smilecare.example/', 'with no link given, the website Google knows is used');
  r = await drive({ google: true, places: p, enrich: async () => SITE_FACTS }, [...HEAD, 'www.smilecare.example']);
  assert.match(say9(r), /Phone: \+91 9000000001 \(from Google\)/, 'Google leads on the phone number'); assert.match(say9(r), /Services: .*\(from your website\)/);
  r = await turn(r.ob, 'yes', {}); assert.equal(r.ob.address, '12 Road No 3, Pune'); assert.equal(r.ob.web, 'https://www.smilecare.example', 'the link the owner typed wins');
  // an answer already typed is kept: change services first, then accept the card
  r = await drive({ google: false, enrich: async () => SITE_FACTS }, [...HEAD, 'www.smilecare.example', 'change services']);
  assert.equal(r.ob.step, 'services'); assert.equal(r.ob.returnTo, 'confirm'); assert.equal(r.ob.phone, '9876543210', 'saying "change services" also accepts the rest of the card');
  r = await turn(r.ob, 'Braces', {}); assert.equal(r.ob.step, 'confirm'); assert.deepEqual(r.ob.services, ['Braces']);
});

test('skip, back and start over work across the new steps, and resuming the card shows it again', async () => {
  const io = { enrich: async () => SITE_FACTS };
  let r = await drive(io, [...HEAD, 'skip']); assert.equal(r.ob.step, 'services'); assert.equal(r.ob.web, '');
  r = await turn(r.ob, 'back', io); assert.equal(r.ob.step, 'web');
  r = await turn(r.ob, 'www.smilecare.example', io); assert.equal(r.ob.step, 'found');
  r = await turn(r.ob, '', io); assert.equal(r.ob.step, 'found'); assert.match(say9(r), /Here is what I found/); // resume with no text
  r = await turn(r.ob, 'back', io); assert.equal(r.ob.step, 'web', 'back from the card goes to the link question');
  r = await turn(r.ob, 'www.smilecare.example', io); r = await turn(r.ob, 'yes', io); assert.equal(r.ob.step, 'goal');
  r = await turn(r.ob, 'back', io); assert.equal(r.ob.step, 'audience');
  r = await turn(r.ob, 'start over', io); assert.equal(r.ob.step, 'role'); assert.equal(r.ob.found, undefined);
  // goal: optional; a bad one gets the fixed message and the same question
  r = await drive({}, [...HEAD, 'skip', 'Check-up', 'Families']); assert.equal(r.ob.step, 'goal');
  r = await turn(r.ob, 'x', {}); assert.equal(r.ob.step, 'goal'); assert.ok(say9(r).includes(R.MSG.goal));
  r = await turn(r.ob, 'skip', {}); assert.equal(r.ob.step, 'confirm'); assert.doesNotMatch(say9(r), /Goal:/);
});

// ---------- ONB-9.4: the server stores goal, hours and about, and checks them again ----------
test('the goal typed in the chat is saved on the account; hours, about and goal sent straight to the server are checked again', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic', 'Smile Care', 'Pune', 'skip', 'Check-up', 'Families', 'more repeat patients', 'yes']);
    let c = (await s.api('/api/clinic', undefined, a.tok)).d;
    assert.equal(c.profile.goal, 'more repeat patients'); assert.equal(c.profile.hours, ''); assert.equal(c.profile.about, '');
    const ok = await s.api('/api/clinic/profile', { hours: 'Mon-Sat 9am-6pm', about: 'Family dental clinic in Pune.' }, a.tok);
    assert.equal(ok.status, 200, JSON.stringify(ok.d));
    c = (await s.api('/api/clinic', undefined, a.tok)).d;
    assert.equal(c.profile.hours, 'Mon-Sat 9am-6pm'); assert.equal(c.profile.about, 'Family dental clinic in Pune.'); assert.equal(c.profile.goal, 'more repeat patients', 'a field that was not sent is kept');
    for (const [k, v] of [['hours', '<script>alert(1)</script> open'], ['about', 'x'.repeat(301)], ['goal', 'a'.repeat(81)], ['goal', 'qqqqq']]) {
      const bad = await s.api('/api/clinic/profile', { [k]: v }, a.tok);
      assert.equal(bad.status, 400, k + ' ' + JSON.stringify(bad.d)); assert.ok(bad.d.fields && bad.d.fields[k], k);
    }
    const cleared = await s.api('/api/clinic/profile', { goal: '' }, a.tok); assert.equal(cleared.status, 200);
    assert.equal((await s.api('/api/clinic', undefined, a.tok)).d.profile.goal, '');
  } finally { await s.stop(); }
});

test('with the link reader switched ON in the server, a link to an internal address is refused by the public-address guard and onboarding just asks the questions', async () => {
  const { s, account, say } = await boot({ ONB_ENRICH: '' });
  try {
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic', 'Smile Care', 'Pune']);
    const r = await say(a.tok, 'intranet.local');
    assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.step, 'services'); assert.match(text(r), /ask you the details/);
    const g = await say(a.tok, 'google'); assert.equal(g.status, 200);
    // no GOOGLE_PLACES_KEY on the test server: the Google option is not even mentioned at the link question
    const b = await account(); await run(say, b.tok, ['', 'dental clinic', 'Smile Care', 'Pune']);
    assert.doesNotMatch(text(await say(b.tok, '')), /google/i);
  } finally { await s.stop(); }
});

test('Chief\'s workspace profile carries the saved website and the owner\'s goal (it used to say "Website: none yet" whatever was saved)', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    await run(say, a.tok, ['', 'dental clinic', 'Smile Care', 'Pune', 'www.smilecare.example', 'Check-up', 'Families', 'more repeat patients', 'yes']);
    await s.api('/api/clinic/profile', { website: 'smilecare.example' }, a.tok);
    const data = Object.values(JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'kv.json'), 'utf8'))).find((x) => x && x.k === 'as_data:' + a.email);
    const wp = JSON.parse(data.v).wp.profile;
    assert.equal(wp.website, 'https://smilecare.example'); assert.match(wp.help, /wants more: more repeat patients/);
  } finally { await s.stop(); }
});

// ---------- ONB-9.7: tap-to-answer chips come from Chief; the page only draws them ----------
test('Chief sends tap-to-answer shortcuts for the steps that have an obvious answer; each one sends text the owner could have typed', async () => {
  const { s, account, say } = await boot();
  try {
    const a = await account();
    let r = await say(a.tok, ''); assert.deepEqual(r.d.replies, [], 'no shortcut for the open first question');
    r = await say(a.tok, 'dental clinic'); r = await say(a.tok, 'Smile Care'); r = await say(a.tok, 'Pune');
    assert.equal(r.d.step, 'web'); assert.deepEqual(r.d.replies.map((q) => q.send), ['skip'], 'no Google shortcut when the server has no Places key');
    r = await say(a.tok, 'skip'); assert.deepEqual(r.d.replies, []);
    r = await run(say, a.tok, ['Check-up', 'Families']); assert.equal(r.d.step, 'goal');
    assert.deepEqual(r.d.replies.map((q) => q.label), ['New customers', 'Repeat customers', 'More reviews', 'Skip']);
    const pick = r.d.replies[1]; r = await say(a.tok, pick.send); assert.equal(r.d.step, 'confirm'); assert.match(text(r), /Goal: More repeat customers/);
    assert.deepEqual(r.d.replies.map((q) => q.send), ['yes']);
  } finally { await s.stop(); }
  // the found card and the Google option, with the step machine driven directly
  const io = { google: true, enrich: async () => SITE_FACTS };
  let r = await drive(io, [...HEAD, 'www.smilecare.example']);
  assert.deepEqual(r.replies.map((q) => q.send), ['yes', 'no']);
  r = await drive(io, HEAD); assert.deepEqual(r.replies.map((q) => q.send), ['google', 'skip']);
  for (const q of r.replies) assert.ok(q.label && q.send);
});

test('the AI reading of a page is opt-in: off for the platform key, on only with ONB_ENRICH_AI=on or the owner\'s own key (checked in the source of the lookup wiring)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'clinic.js'), 'utf8');
  const wiring = src.slice(src.indexOf('function onbLookups'), src.indexOf('const formHits'));
  assert.match(wiring, /ONB_ENRICH_AI[^\n]*=== 'on'/); assert.match(wiring, /source === 'own'/);
  assert.doesNotMatch(wiring, /!== 'off'/, 'no longer on by default');
});

test('the page draws the shortcuts it is sent and has no question or answer wording of its own; Settings has the new fields', () => {
  const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');
  assert.match(html, /data-cb-say=/); assert.match(html, /cb\.replies = Array\.isArray\(r\.replies\)/);
  assert.doesNotMatch(html, /Look me up on Google|Yes, that’s right|More repeat customers/, 'the shortcut wording lives in the script file only');
  for (const f of ['hours', 'prices', 'about', 'goal']) assert.match(html, new RegExp('name="' + f + '"'), f + ' is editable in Settings');
  assert.match(html, /Finish your profile/);
});
