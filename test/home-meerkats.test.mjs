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

test('UI-16.1: the cast is seven meerkats with one lead; only the explorer wears a prop (the hat)', () => {
  assert.equal(H.CAST.length, 7);
  assert.equal(new Set(H.CAST.map((m) => m.id)).size, 7, 'unique ids');
  assert.equal(H.CAST.filter((m) => m.lead).length, 1, 'exactly one lead');
  assert.equal(H.CAST.find((m) => m.lead).id, 'lead');
  const props = H.CAST.map((m) => m.prop).filter(Boolean).sort();
  assert.deepEqual(props, ['hat'], 'every meerkat is the reference picture; the explorer also wears a hat');
  const lead = H.CAST.find((m) => m.lead);
  for (const m of H.CAST) assert.ok(m.w <= lead.w, m.id + ' is not bigger than the lead');
  for (const m of H.CAST) { assert.ok([1, 2, 3].includes(m.row), m.id + ' row'); assert.ok(m.cx >= 0 && m.cx <= 100, m.id + ' cx'); assert.ok(H.GAZE[m.gaze], m.id + ' starts with a known gaze'); }
});

test('UI-17.3: every meerkat is the reference picture in two layers (body, turning head), decorative, loading only the two team images', () => {
  for (const m of H.CAST) {
    const h = H.html(m);
    assert.match(h, /^<div class="mk"/, m.id);
    assert.match(h, /aria-hidden="true"/, m.id + ' is decorative');
    assert.match(h, /class="mk-head"/);
    assert.match(h, /class="mk-bodyimg"/);
    assert.match(h, new RegExp('data-id="' + m.id + '"'));
    assert.doesNotMatch(h, /<script|href=|on\w+=/i, m.id);
    assert.deepEqual([...h.matchAll(/src="([^"]+)"/g)].map((x) => x[1]), ['/assets/landing/meerkat-body.webp', '/assets/landing/meerkat-head.webp'], m.id + ' loads only the two team pictures');
    assert.equal((h.match(/alt=""/g) || []).length, 2, m.id + ' pictures are decorative');
    assert.equal(/class="mk-prop mk-hat"/.test(h), m.prop === 'hat', m.id + ' hat');
  }
  assert.equal(H.html(H.CAST.find((m) => m.flip)).includes('--fx:-1'), true, 'some are mirrored so the crew is not a row of clones');
  assert.equal(H.html(H.CAST[0]).includes('--fx:1'), true);
  assert.doesNotMatch(H.CSS.replace('filter: drop-shadow(0 18px 24px rgba(249,115,22,.3));', ''), /filter|blur\(/, 'only the marketing ring uses its orange glow');
  for (const f of ['meerkat-head.webp', 'meerkat-body.webp']) assert.ok(fs.statSync(path.join(ROOT, 'assets', 'landing', f)).size < 60000, f + ' stays small');
  assert.match(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), /assets\\\/landing\\\/\[a-z0-9-\]\+\\\.\(\?:png\|webp\)/, 'the server already serves landing webp files');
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
  assert.doesNotMatch(css.replace('filter: drop-shadow(0 18px 24px rgba(249,115,22,.3));', ''), /backdrop-filter|filter\s*:|blur\(/, 'the home page uses no blur anywhere');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(max-width: 600px\)/, 'a phone layout');
  assert.match(css, /pointer-events:\s*none/, 'the crew never blocks a click');
  assert.match(css, /mask-image/, 'the lower bodies fade into the horizon');
  for (const name of ['mk-flip', 'mk-bodyimg', 'mk-head']) assert.match(css, new RegExp('\\.' + name), name + ' has rules');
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
const read = (page) => page.evaluate(() => [...document.querySelectorAll('.mk-crew .mk-ts')].map((m) => ({ id: m.dataset.id, blinks: +m.dataset.blinks, gaze: m.dataset.gaze, gx: parseFloat(m.style.getPropertyValue('--gx')) })));

// ---------- UI-16.2: the marketing ring in the hero ----------


test('marketing ring: five self-hosted meerkats, orbit and labels; blinking leaves the prompt usable', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const { ctx, page, errors } = await openHome(s, browser);
    assert.equal(await page.locator('.hero .mk-ring-stage img.mk-ts').count(), 5);
    assert.equal(await page.locator('.mk-ring-stage .mk-ring').count(), 3);
    assert.equal(await page.locator('.mk-ring-stage .mk-r1').evaluate(e => getComputedStyle(e, '::after').backgroundColor), 'rgb(249, 115, 22)');
    assert.deepEqual(await page.locator('.mk-ring-stage .mk-tl').allTextContents(), ['Front Desk', 'CRM', 'Funnel', 'Social', 'Chief']);
    assert.equal(await page.locator('.mk-crew[aria-hidden="true"]').count(), 1);
    assert.equal(await page.locator('.mk-crew').evaluate(e => getComputedStyle(e).pointerEvents), 'none');
    for (const kind of ['team', 'chief']) for (const state of ['open', 'blink']) {
      const file = 'meerkat-' + kind + '-' + state + '.png';
      const r = await fetch(s.base + '/brand/' + file);
      assert.equal(r.status, 200, file);
      assert.match(r.headers.get('content-type') || '', /image\/png/);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), fs.readFileSync(path.join(ROOT, 'brand', file)));
    }
    await page.waitForFunction(() => [...document.querySelectorAll('.mk-crew .mk-ts')].every(m => +m.dataset.blinks >= 1 && m.complete && m.naturalWidth > 0), null, { timeout: 12000 });
    const sources = await page.locator('.mk-crew .mk-ts').evaluateAll(ims => ims.map(i => ({ origin: new URL(i.src).origin, local: location.origin, src: i.getAttribute('src') })));
    assert.ok(sources.every(i => i.origin === i.local));
    assert.match(sources[4].src, /meerkat-chief-(open|blink)\.png/);
    await page.locator('#prompt').fill('hello'); await page.locator('#prompt').click();
    assert.equal(await page.locator('#prompt').inputValue(), 'hello');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});

test('marketing ring: centred and fully visible on desktop, tablet and phones', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    for (const [w, h, touch] of [[1366, 768, false], [820, 1100, false], [390, 844, true], [320, 640, true]]) {
      const { ctx, page, errors } = await openHome(s, browser, { viewport: { width: w, height: h }, touch });
      await page.waitForTimeout(1300);
      const b = await page.evaluate(() => {
        const c = document.querySelector('.mk-ring-stage'), crew = c.getBoundingClientRect();
        const hero = document.querySelector('.hero').getBoundingClientRect();
        const chief = c.querySelector('.mk-ts-chief');
        const images = [...c.querySelectorAll('.mk-ts')];
        const labels = [...c.querySelectorAll('.mk-tl')].filter(e => getComputedStyle(e).display !== 'none');
        return {
          contentBottom: Math.max(...['#card', '#chips', '.hero .fine'].map(q => document.querySelector(q).getBoundingClientRect().bottom)),
          top: crew.top, bottom: crew.bottom, heroBottom: hero.bottom,
          center: (crew.left + crew.right) / 2,
          chiefCenter: crew.left + chief.offsetLeft + chief.offsetWidth / 2,
          count: images.length, labels: labels.length,
          inside: [...images, ...labels].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= crew.top && r.bottom <= crew.bottom; }),
          loaded: [...document.querySelectorAll('.mk img, .mk-ts')].every(i => i.complete && i.naturalWidth > 0),
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      });
      assert.ok(b.top >= b.contentBottom + 12, w + ': clear of the prompt and chips');
      assert.ok(b.bottom <= b.heroBottom + 1, w + ': inside the hero');
      assert.ok(Math.abs(b.center - w / 2) <= 1, w + ': ring centred');
      assert.ok(Math.abs(b.chiefCenter - w / 2) <= 1, w + ': Chief centred');
      assert.equal(b.inside, true, w + ': all meerkats and labels visible');
      assert.equal(b.count, 5);
      assert.equal(b.labels, w <= 600 ? 0 : 5);
      assert.equal(b.loaded, true);
      assert.equal(b.overflow, false);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); await s.stop(); }
});

test('marketing ring: pauses off screen and respects reduced motion', homeTest, async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  try {
    const n = await openHome(s, browser, { viewport: { width: 390, height: 844 }, touch: true });
    await n.page.locator('.mk-ring-stage').scrollIntoViewIfNeeded();
    await n.page.waitForFunction(() => !document.querySelector('.mk-ring-stage').classList.contains('mk-off'));
    assert.equal(await n.page.locator('.mk-ts').first().evaluate(e => getComputedStyle(e).animationName), 'mk-ring-jump-sm');
    await n.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await n.page.waitForFunction(() => getComputedStyle(document.querySelector('.mk-ts')).animationPlayState === 'paused');
    const paused = await n.page.locator('.mk-ts').evaluateAll(ims => ims.map(i => [i.getAttribute('src'), i.dataset.blinks || '0']));
    await n.page.waitForTimeout(1000);
    assert.deepEqual(await n.page.locator('.mk-ts').evaluateAll(ims => ims.map(i => [i.getAttribute('src'), i.dataset.blinks || '0'])), paused);
    await n.ctx.close();

    const r = await openHome(s, browser, { reducedMotion: 'reduce' });
    const state = () => r.page.evaluate(() => ({
      animations: [...document.querySelectorAll('.mk-ring-stage .mk-ts, .mk-ring-stage .mk-r1')].map(e => getComputedStyle(e).animationName),
      images: [...document.querySelectorAll('.mk-ring-stage .mk-ts')].map(e => [e.getAttribute('src'), e.dataset.blinks || '0'])
    }));
    const before = await state();
    assert.deepEqual(before.animations, Array(6).fill('none'));
    await r.page.waitForTimeout(2500);
    assert.deepEqual(await state(), before);
    await r.ctx.close();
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
