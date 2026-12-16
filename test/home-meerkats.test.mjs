// UI-16: the meerkat crew on the home page (lib/home-meerkats-client.js, served at /home-meerkats.js, loaded by home.html).
// The one file owns the cast (seven meerkats, one lead), the drawing, the random blink / look scheduler and its CSS, and builds the
// crew into the hero by itself. These tests pin that contract: the file is served and browser-safe, the cast and markup are
// complete and decorative, the scheduler is random but bounded, the CSS only moves transform/opacity and never uses a blur
// (the home page's own rule), and the page loads it by an absolute path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, startServer } from './helpers.mjs';

const FILE = path.join(ROOT, 'lib', 'home-meerkats-client.js');
await import(pathToFileURL(FILE).href); // attaches window.HomeMeerkats in a browser and globalThis.HomeMeerkats here
const H = globalThis.HomeMeerkats;

test('UI-16.1: the crew file is served, is plain browser JS, and Vercel copies it too', async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  try {
    const r = await fetch(s.base + '/home-meerkats.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /javascript/);
    const body = await r.text();
    assert.match(body, /HomeMeerkats/);
    const code = body.replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /['"`]node:|\brequire\(|^\s*import\s|\bprocess\.|\bBuffer\b/m, 'browser-safe: no node: imports, ever');
  } finally { await s.stop(); }
  const build = fs.readFileSync(path.join(ROOT, 'scripts', 'vercel-build.mjs'), 'utf8');
  assert.match(build, /lib\/home-meerkats-client\.js['"`]\s*,\s*`\$\{OUT\}\/home-meerkats\.js`/, 'vercel-build copies it next to chief-mascot.js');
});

test('UI-16.1: the cast is seven meerkats with one lead, and the props from the design', () => {
  assert.equal(H.CAST.length, 7);
  assert.equal(new Set(H.CAST.map((m) => m.id)).size, 7, 'unique ids');
  assert.equal(H.CAST.filter((m) => m.lead).length, 1, 'exactly one lead');
  assert.equal(H.CAST.find((m) => m.lead).id, 'lead');
  const props = H.CAST.map((m) => m.prop).filter(Boolean).sort();
  assert.deepEqual(props, ['cheek', 'chin', 'chin', 'hat', 'pencil'].sort(), 'hat, pencil, hand on cheek, hand on chin (the lead and one more)');
  const lead = H.CAST.find((m) => m.lead);
  for (const m of H.CAST) assert.ok(m.w <= lead.w, m.id + ' is not bigger than the lead');
  for (const m of H.CAST) { assert.ok([1, 2, 3].includes(m.row), m.id + ' row'); assert.ok(m.cx >= 0 && m.cx <= 100, m.id + ' cx'); assert.ok(H.GAZE[m.gaze], m.id + ' starts with a known gaze'); }
});

test('UI-16.1: every meerkat draws blinkable eyes, is decorative, and loads nothing from outside', () => {
  for (const m of H.CAST) {
    const h = H.html(m);
    assert.match(h, /^<div class="mk"/, m.id);
    assert.match(h, /aria-hidden="true"/, m.id + ' is decorative');
    assert.equal((h.match(/class="mk-lid"/g) || []).length, 2, m.id + ' two lids (the blink)');
    assert.equal((h.match(/class="mk-pupil"/g) || []).length, 2, m.id + ' two pupils (the gaze)');
    assert.match(h, /class="mk-head"/);
    assert.match(h, /class="mk-body"/);
    assert.match(h, new RegExp('data-id="' + m.id + '"'));
    assert.doesNotMatch(h, /<image|<script|src=|on\w+=/i, m.id + ' draws only inline shapes');
    assert.doesNotMatch(h.replace(/href="#mk-[\w-]+"/g, ''), /href=/i, m.id + ' only <use>s the shared fur, never a file');
    for (const [, id] of h.matchAll(/href="#(mk-[\w-]+)"/g)) assert.ok(H.DEFS.includes('id="' + id + '"'), m.id + ' uses the shared ' + id);
    assert.ok((h.match(/href="#mk-fringe-/g) || []).length === 2 && (h.match(/href="#mk-fur-/g) || []).length === 2, m.id + ' has fur strands inside and a fuzzy fringe around');
    assert.doesNotMatch(h.replace(/url\(#mk-[\w-]+\)/g, ''), /url\(/, m.id + ' only points at the shared gradients, never outside');
    for (const [, id] of h.matchAll(/url\(#(mk-[\w-]+)\)/g)) assert.ok(H.DEFS.includes('id="' + id + '"'), m.id + ' uses ' + id + ', which the shared defs define');
    assert.equal((h.match(/class="mk-patch"/g) || []).length, 2, m.id + ' dark eye patches (the real marking)');
    assert.equal((h.match(/class="mk-glint"/g) || []).length, 2, m.id + ' a highlight in each eye');
    assert.match(h, /class="mk-rim"/, m.id + ' is rim-lit by the horizon');
    assert.equal(/class="mk-prop mk-hat"/.test(h), m.prop === 'hat', m.id + ' hat');
    assert.equal(/class="mk-prop mk-pencil"/.test(h), m.prop === 'pencil', m.id + ' pencil');
    assert.equal(/class="mk-prop mk-hand"/.test(h), m.prop === 'cheek' || m.prop === 'chin', m.id + ' hand');
  }
  // lifelike by paint: shared gradients and a hair pattern, defined once, and no filter anywhere
  assert.match(H.DEFS, /^<svg[^>]*id="mk-defs"[^>]*aria-hidden="true"/);
  assert.ok((H.DEFS.match(/<linearGradient/g) || []).length >= 6, 'fur gradients for the depth rows');
  for (const id of ['mk-fur-head', 'mk-fur-torso', 'mk-fringe-head', 'mk-fringe-torso']) assert.match(H.DEFS, new RegExp('<g id="' + id + '">(?:<path class="f[a-z]" d="M[^"]+"/>){3,}'), id + ' is a bundle of hair strokes in several tones');
  assert.ok((H.DEFS.match(/q-?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+/g) || []).length > 600, 'hundreds of individual strands');
  assert.match(H.DEFS, /<clipPath id="mk-clip-head">/, 'strands stay inside the body');
  assert.doesNotMatch(H.DEFS, /<filter|<image|href=/, 'no filters, nothing loaded');
  assert.ok(H.DEFS.length < 80000, 'the shared fur stays small: ' + H.DEFS.length);
  assert.match(H.html(H.CAST[1], { crop: true }), /viewBox="[^"]*"/, 'a cropped bust for the peekers');
  assert.notEqual(H.html(H.CAST[1], { crop: true }), H.html(H.CAST[1]));
});

test('UI-16.1: blinking and looking are random but bounded, and a seed repeats', () => {
  const r = H.rng(7);
  for (let i = 0; i < 500; i++) {
    const b = H.blinkDelay(r), l = H.lookDelay(r);
    assert.ok(b >= 2200 && b <= 6500, 'blink delay ' + b);
    assert.ok(l >= 1800 && l <= 5000, 'look delay ' + l);
  }
  let prev = 'camera';
  const seen = new Set();
  for (let i = 0; i < 400; i++) { const g = H.pickGaze(r, prev); assert.notEqual(g, prev, 'never the same gaze twice'); assert.ok(H.GAZE[g]); seen.add(g); prev = g; }
  assert.equal(seen.size, Object.keys(H.GAZE).length, 'every gaze gets used');
  const a = H.rng(42), b = H.rng(42), c = H.rng(43);
  const seq = (g) => [g(), g(), g(), g()].join();
  assert.equal(seq(a), seq(b), 'same seed, same sequence');
  assert.notEqual(seq(H.rng(42)), seq(c), 'another seed, another sequence');
  for (const g of Object.values(H.GAZE)) { assert.ok(Math.abs(g.x) <= 1 && Math.abs(g.y) <= 1); }
  const far = H.cursorGaze({ x: 0, y: 0 }, { x: -5000, y: 0 }, 800, 600);
  assert.equal(far.x, -1, 'far left is clamped to -1');
  assert.equal(far.y, 0);
  assert.equal(H.cursorGaze({ x: 0, y: 0 }, { x: 9000, y: 9000 }, 800, 600).y, 1, 'far below is clamped to 1');
  assert.ok(Math.abs(H.cursorGaze({ x: 100, y: 100 }, { x: 100, y: 100 }, 800, 600).x) < 1e-9, 'a cursor on the lead is a camera look');
});

test('UI-16.1: the CSS only moves transform and opacity, never blurs, and honours reduced motion', () => {
  const css = H.CSS;
  const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)];
  assert.ok(frames.length >= 3, 'rise, breathe and peek keyframes');
  for (const [, name, body] of frames) for (const decl of body.matchAll(/\{([^}]*)\}/g)) for (const p of decl[1].split(';').map((x) => x.split(':')[0].trim()).filter(Boolean)) assert.ok(['transform', 'opacity'].includes(p), `@keyframes ${name} animates ${p}`);
  assert.doesNotMatch(css, /backdrop-filter|filter\s*:|blur\(/, 'the home page uses no blur anywhere');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(max-width: 600px\)/, 'a phone layout');
  assert.match(css, /pointer-events:\s*none/, 'the crew never blocks a click');
  assert.match(css, /mask-image/, 'the lower bodies fade into the horizon');
  for (const name of ['mk-lid', 'mk-pupil', 'mk-head']) assert.match(css, new RegExp('\\.' + name), name + ' has rules');
});

// ---------- UI-16.2: the crew in the hero of home.html ----------
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const home = fs.readFileSync(path.join(ROOT, 'home.html'), 'utf8');

test('UI-16.2: home.html loads the crew by an absolute path, once, before home.js; home.css and home.js stay untouched', () => {
  assert.equal((home.match(/home-meerkats\.js/g) || []).length, 1);
  assert.match(home, /<script src="\/home-meerkats\.js" defer><\/script>\s*<script src="\/home\.js"><\/script>/, 'absolute path: pack pages are served from sub-folders on Vercel');
  for (const f of ['home.css', 'home.js']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /meerkat|\bmk-/i, f + ' does not know about the crew');
});

const CAST_IDS = ['lead', 'explorer', 'plain-a', 'chin', 'cheek', 'plain-b', 'pencil'];
const homeTest = { skip: (!EXE || !pw) && 'no browser', timeout: 180000 };
async function openHome(s, browser, o = {}) {
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 1150 }, reducedMotion: o.reducedMotion || 'no-preference', hasTouch: !!o.touch, isMobile: !!o.touch });
  await ctx.addInitScript(() => { window.__hmSeed = 11; }); // a seeded random source: the same crew behaviour every run
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(s.base + '/');
  await page.locator('.hero .mk-crew').waitFor({ timeout: 8000 });
  return { ctx, page, errors };
}
const read = (page) => page.evaluate(() => [...document.querySelectorAll('.mk-crew .mk')].map((m) => ({ id: m.dataset.id, blinks: +m.dataset.blinks, gaze: m.dataset.gaze, gx: parseFloat(m.style.getPropertyValue('--gx')) })));

test('UI-16.2 in a real browser: seven meerkats in the hero blink and look at random, the page keeps working', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page, errors } = await openHome(s, browser);
    const before = await read(page);
    assert.equal(before.length, 7, 'seven meerkats');
    assert.equal(await page.locator('.mk-crew[aria-hidden="true"]').count(), 1, 'decorative');
    assert.equal(await page.locator('.mk-crew').evaluate((e) => getComputedStyle(e).pointerEvents), 'none', 'never blocks a click');
    await page.evaluate(() => { window.__gz = {}; const o = new MutationObserver((rs) => rs.forEach((r) => { const id = r.target.dataset.id; window.__gz[id] = (window.__gz[id] || 0) + 1; })); document.querySelectorAll('.mk-crew .mk').forEach((m) => o.observe(m, { attributes: true, attributeFilter: ['data-gaze'] })); });
    await page.waitForFunction(() => [...document.querySelectorAll('.mk-crew .mk')].every((m) => +m.dataset.blinks >= 1), null, { timeout: 12000 }); // every one blinks (the blink delay is at most 6.5 s)
    await page.waitForFunction(() => Object.keys(window.__gz).length === 7, null, { timeout: 12000 }); // and every one changes where it looks (the look delay is at most 5 s)
    const gz = await page.evaluate(() => window.__gz);
    for (const m of CAST_IDS) assert.ok(gz[m] >= 1, m + ' looked somewhere else');
    assert.equal(await page.locator('#prompt').isVisible(), true, 'the prompt box is still there');
    await page.locator('#prompt').fill('hello'); await page.locator('#prompt').click(); // the crew must not eat clicks
    assert.equal(await page.locator('#prompt').inputValue(), 'hello');
    assert.deepEqual(errors, [], 'no page errors');
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('UI-17.1 in a real browser: the shared paint is on the page once and every meerkat\'s gradient resolves', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page } = await openHome(s, browser);
    const r = await page.evaluate(() => {
      const ids = new Set(); for (const m of document.querySelectorAll('.mk')) for (const x of m.innerHTML.matchAll(/url\(#(mk-[\w-]+)\)/g)) ids.add(x[1]);
      return { defs: document.querySelectorAll('#mk-defs').length, missing: [...ids].filter((i) => !document.getElementById(i)), n: ids.size, count: document.querySelectorAll('.mk').length };
    });
    assert.equal(r.defs, 1, 'one defs block for the whole page');
    assert.deepEqual(r.missing, []);
    assert.ok(r.n >= 6 && r.count >= 8, 'the crew and its peekers use the shared paint');
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('UI-16.2 in a real browser: only the lead follows the cursor, then goes back to looking around', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page } = await openHome(s, browser);
    await page.waitForTimeout(1500);
    await page.mouse.move(8, 300); await page.mouse.move(6, 310);
    await page.waitForFunction(() => document.querySelector('.mk[data-lead]').dataset.gaze === 'cursor', null, { timeout: 2000 });
    const m = await read(page);
    assert.ok(m.find((x) => x.id === 'lead').gx < -0.5, 'the lead looks hard left: ' + m.find((x) => x.id === 'lead').gx);
    assert.deepEqual(m.filter((x) => x.gaze === 'cursor').map((x) => x.id), ['lead'], 'nobody else follows');
    await page.waitForFunction(() => document.querySelector('.mk[data-lead]').dataset.gaze !== 'cursor', null, { timeout: 4000 }); // 2 s after the last move
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('UI-16.2 in a real browser: reduced motion = still poses; off-screen = timers stopped', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const r = await openHome(s, browser, { reducedMotion: 'reduce' });
    const a = await read(r.page);
    await r.page.mouse.move(6, 300); await r.page.waitForTimeout(7500);
    const b = await read(r.page);
    assert.deepEqual(b, a, 'no blink, no look, no cursor follow when the visitor asked for less motion');
    assert.equal(await r.page.locator('.mk[data-follow]').count(), 0);
    await r.ctx.close();
    const n = await openHome(s, browser);
    await n.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); // the hero leaves the screen
    await n.page.waitForTimeout(900);
    const c = await read(n.page); await n.page.waitForTimeout(7500); const d = await read(n.page);
    assert.deepEqual(d, c, 'nothing runs while nobody can see the crew');
    assert.equal(await n.page.locator('.mk-crew.mk-off').count(), 1, 'and the breathing is paused too');
    await n.page.evaluate(() => window.scrollTo(0, 0)); await n.page.waitForFunction(() => !document.querySelector('.mk-crew').classList.contains('mk-off'), null, { timeout: 3000 });
    await n.ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('UI-16.2 in a real browser: the crew stands in the hero\'s empty bottom and never covers the prompt, chips or small print',
  homeTest, async () => {
    const s = await startServer({ RATE_LIMIT: 'off' });
    const browser = await pw.chromium.launch({ executablePath: EXE });
    try {
      for (const [w, h, touch] of [[1440, 900, false], [1280, 720, false], [820, 1100, false], [390, 844, true]]) {
        const { ctx, page } = await openHome(s, browser, { viewport: { width: w, height: h }, touch });
        await page.waitForTimeout(1300); // the hero's own entrance animation moves the content for the first second
        const box = await page.evaluate(() => {
          const r = (q) => { const e = document.querySelector(q); return e ? e.getBoundingClientRect().bottom + window.scrollY : 0; };
          const crew = document.querySelector('.mk-crew').getBoundingClientRect(), hero = document.querySelector('.hero').getBoundingClientRect();
          const vis = [...document.querySelectorAll('.mk-crew .mk')].filter((m) => getComputedStyle(m).display !== 'none');
          return { contentBottom: Math.max(r('#card'), r('#chips'), r('.hero .fine')), crewTop: crew.top + window.scrollY, heroBottom: hero.bottom + window.scrollY, headTop: Math.min(...vis.map((m) => m.getBoundingClientRect().top + window.scrollY)), shown: vis.length, vw: window.innerWidth, scrollW: document.documentElement.scrollWidth };
        });
        assert.ok(box.headTop >= box.contentBottom + 12, `${w}x${h}: the tallest head ${box.headTop} stays clear of the content ${box.contentBottom}`);
        assert.ok(box.heroBottom - box.crewTop <= 300 && box.crewTop < box.heroBottom, 'sits at the bottom of the hero');
        assert.equal(box.scrollW <= box.vw, true, `${w}x${h}: no sideways scroll`);
        assert.equal(box.shown, w <= 600 ? 5 : 7, `${w}: ${w <= 600 ? 'five on a phone' : 'all seven'}`);
        await ctx.close();
      }
    } finally { await browser.close(); await s.stop(); }
  });

test('UI-16.2 in a real browser: a crew that starts below the screen rises soon after you scroll to it (not after the long first-paint delay)', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page } = await openHome(s, browser, { viewport: { width: 390, height: 844 }, touch: true });
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.mk-crew .mk')].filter((m) => getComputedStyle(m).display !== 'none').every((m) => getComputedStyle(m.firstChild).opacity === '0')), true, 'nothing is drawn while nobody can see it');
    await page.evaluate(() => { const h = document.querySelector('.hero').getBoundingClientRect().bottom + scrollY; scrollTo(0, h - innerHeight + 20); });
    await page.waitForFunction(() => [...document.querySelectorAll('.mk-crew .mk')].filter((m) => getComputedStyle(m).display !== 'none').every((m) => getComputedStyle(m.firstChild).opacity === '1'), null, { timeout: 2100 });
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

// ---------- UI-16.3: single meerkats that rise above the later sections ----------
test('UI-16.3: the peeker table names real cast members (never the lead), alternates sides, and keeps two for phones', () => {
  assert.equal(H.PEEK.length, 4);
  assert.equal(new Set(H.PEEK.map((p) => p.host)).size, 4, 'one peeker per section');
  for (const p of H.PEEK) {
    const m = H.CAST.find((x) => x.id === p.id);
    assert.ok(m, p.id + ' is in the cast');
    assert.ok(!m.lead, 'only the lead follows the cursor, and it lives in the hero');
    assert.ok(p.side === 'l' || p.side === 'r');
    assert.match(p.host, /^#[\w-]+$/);
  }
  assert.ok(H.PEEK.every((p, i) => i === 0 || p.side !== H.PEEK[i - 1].side), 'sides alternate down the page');
  assert.equal(H.PEEK.filter((p) => p.sm).length, 2, 'two on phones');
  assert.ok(new Set(H.PEEK.map((p) => p.id)).size >= 3, 'different characters');
  const h = H.html(H.CAST[1], { crop: true, gaze: 'left' });
  assert.match(h, /data-row="1"/, 'a single peeker is drawn in the front colours');
  assert.match(h, /data-gaze="left"/, 'and starts out looking towards the page');
  assert.match(H.CSS, /\.mk-peek:not\(\.up\) \.mk-in \{ opacity: 0; \}/, 'hidden until it is seen');
});

const hostsOnPage = (page) => page.evaluate(() => window.HomeMeerkats.PEEK.map((p) => p.host).filter((q) => document.querySelector(q)));

test('UI-16.3 in a real browser: a peeker rises when its section scrolls into view, then blinks; nothing runs once it is out of view', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page, errors } = await openHome(s, browser);
    const hosts = await hostsOnPage(page);
    assert.ok(hosts.length >= 1, 'at least the pricing section exists on every version of the page: ' + hosts);
    for (const q of hosts) assert.equal(await page.locator(q + ' .mk-peek').count(), 1, q + ' has exactly one peeker');
    const q = hosts[hosts.length - 1];
    const op = () => page.evaluate((sel) => { const e = document.querySelector(sel + ' .mk-peek'); return { up: e.classList.contains('up'), opacity: getComputedStyle(e.querySelector('.mk-in')).opacity, blinks: +e.querySelector('.mk').dataset.blinks, aria: e.closest('[aria-hidden]') !== null || e.getAttribute('aria-hidden') }; }, q);
    const first = await op();
    assert.equal(first.up, false, 'not risen before it is seen');
    assert.equal(first.opacity, '0');
    await page.evaluate((sel) => window.scrollTo({ top: document.querySelector(sel).getBoundingClientRect().top + scrollY - 80, behavior: 'instant' }), q); // the page smooth-scrolls by default; jump instead
    await page.waitForFunction((sel) => { const e = document.querySelector(sel + ' .mk-peek'); return e.classList.contains('up') && getComputedStyle(e.querySelector('.mk-in')).opacity === '1'; }, q, { timeout: 2500 });
    const seen = await op(); assert.ok(seen.aria, 'decorative');
    await page.waitForFunction((a) => +document.querySelector(a.sel + ' .mk-peek .mk').dataset.blinks > a.n, { sel: q, n: seen.blinks }, { timeout: 9000 }); // it blinks (delay <= 6.5 s)
    // out of view: it stops
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.waitForTimeout(900);
    const a = await op(); await page.waitForTimeout(7500); const b = await op();
    assert.equal(b.blinks, a.blinks, 'no blinking while nobody can see it');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('UI-16.3 in a real browser: peekers never cover text, are not clickable, and keep two on a phone', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    for (const [w, h, touch] of [[1280, 900, false], [390, 844, true]]) {
      const { ctx, page } = await openHome(s, browser, { viewport: { width: w, height: h }, touch });
      const r = await page.evaluate(() => {
        const out = [];
        for (const e of document.querySelectorAll('.mk-peek')) {
          const host = e.parentElement, pr = e.getBoundingClientRect() , hr = host.getBoundingClientRect();
          const shown = getComputedStyle(e).display !== 'none';
          // the first text block inside the host (label or heading): the peeker must end above it
          const t = [...host.querySelectorAll('.kick, h2, .eyebrow, .lead, p')].find((x) => !e.contains(x) && x.getBoundingClientRect().height > 0);
          const tr = t ? t.getBoundingClientRect() : null;
          out.push({ host: host.id, shown, pe: getComputedStyle(e).pointerEvents, bottom: pr.bottom, textTop: tr ? tr.top : null, left: pr.left, right: pr.right, vw: innerWidth });
        }
        return { out, sw: document.documentElement.scrollWidth };
      });
      assert.ok(r.out.length >= 1, `${w}: there are peekers`);
      assert.ok(r.sw <= w, `${w}: no sideways scroll`);
      assert.equal(r.out.filter((p) => p.shown).length, w <= 600 ? Math.min(2, r.out.length) : r.out.length, `${w}: ${w <= 600 ? 'two' : 'all'} peekers shown`);
      for (const p of r.out.filter((x) => x.shown)) {
        assert.equal(p.pe, 'none', p.host + ' never blocks a click');
        if (p.textTop != null) assert.ok(p.bottom <= p.textTop + 2, `${w} ${p.host}: peeker bottom ${p.bottom} ends above the text at ${p.textTop}`);
        assert.ok(p.left >= -1 && p.right <= p.vw + 1, `${w} ${p.host}: inside the page width`);
      }
      await ctx.close();
    }
  } finally { await browser.close(); await s.stop(); }
});
