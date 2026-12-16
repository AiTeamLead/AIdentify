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
    assert.doesNotMatch(h, /<image|<script|href=|src=|url\(|on\w+=/i, m.id + ' draws only inline shapes');
    assert.equal(/class="mk-prop mk-hat"/.test(h), m.prop === 'hat', m.id + ' hat');
    assert.equal(/class="mk-prop mk-pencil"/.test(h), m.prop === 'pencil', m.id + ' pencil');
    assert.equal(/class="mk-prop mk-hand"/.test(h), m.prop === 'cheek' || m.prop === 'chin', m.id + ' hand');
  }
  assert.match(H.html(H.CAST.find((m) => m.lead)), /class="mk-brows"/, 'only the lead is worried');
  assert.equal(H.CAST.filter((m) => /class="mk-brows"/.test(H.html(m))).length, 1);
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
