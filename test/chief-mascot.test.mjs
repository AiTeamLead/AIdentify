// UI-15: Chief's mascot (lib/chief-mascot-client.js, served at /chief-mascot.js and drawn by clinic.html and index.html).
// The one shared file owns the artwork, the poses and the rule "what Chief is doing -> which pose". These tests pin that
// contract: the file is served and browser-safe, every step kind the server emits has a pose, the animation CSS only
// touches transform/opacity and honours reduced motion, and the colours stay readable in light and dark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, startServer } from './helpers.mjs';

const FILE = path.join(ROOT, 'lib', 'chief-mascot-client.js');
await import(pathToFileURL(FILE).href); // the file attaches window.ChiefMascot in a browser and globalThis.ChiefMascot here
const M = globalThis.ChiefMascot;

// every `k` the server can put on a step: lib/**/*.js `steps.push({ k: 'x'`, plus the ones the page itself adds
function emittedKinds() {
  const out = new Set(['ran', 'kb']);
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/steps\.push\(\{\s*k:\s*['"]([a-z_]+)['"]/g)) out.add(m[1]); } };
  walk(path.join(ROOT, 'lib'));
  return [...out].sort();
}
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('UI-15.1: the mascot file is served, is plain browser JS, and Vercel copies it too', async () => {
  const s = await startServer({ RATE_LIMIT: 'off' });
  try {
    const r = await fetch(s.base + '/chief-mascot.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /javascript/);
    const body = await r.text();
    assert.match(body, /ChiefMascot/);
    const code = body.replace(/^\s*\/\/.*$/gm, ''); // the header comment may talk about node:; only code counts
    assert.doesNotMatch(code, /['"`]node:|\brequire\(|^\s*import\s|\bprocess\.|\bBuffer\b/m, 'browser-safe: no node: imports, ever');
  } finally { await s.stop(); }
  const build = fs.readFileSync(path.join(ROOT, 'scripts', 'vercel-build.mjs'), 'utf8');
  assert.match(build, /lib\/chief-mascot-client\.js['"`]\s*,\s*`\$\{OUT\}\/chief-mascot\.js`/, 'vercel-build copies it next to onboarding-rules.js');
});

test('UI-15.1: every step kind the server emits maps to a pose (a new kind without one fails here)', () => {
  const kinds = emittedKinds();
  assert.ok(kinds.length >= 15, 'found the kinds: ' + kinds.join(','));
  for (const k of kinds) {
    assert.ok(Object.hasOwn(M.KIND_STATE, k), `step kind "${k}" has no pose in KIND_STATE`);
    assert.ok(M.STATES.includes(M.KIND_STATE[k]), `"${k}" maps to an unknown state ${M.KIND_STATE[k]}`);
    assert.equal(M.stateForSteps([{ k }]), M.KIND_STATE[k]);
  }
  assert.equal(M.stateForSteps([]), 'thinking', 'no steps yet = thinking');
  assert.equal(M.stateForSteps([{ k: 'web' }, { k: 'kb' }]), 'reading', 'the newest step wins');
  assert.equal(M.stateForSteps([{ k: 'never-seen' }]), 'working', 'an unknown kind still shows Chief busy');
});

test('UI-15.1: what Chief finished with decides the pose (waiting beats success; error is error)', () => {
  assert.equal(M.stateForMessage({ st: 'thinking', steps: [] }), 'thinking');
  assert.equal(M.stateForMessage({ st: 'thinking', live: [{ k: 'web' }] }), 'searching');
  assert.equal(M.stateForMessage({ st: 'error' }), 'error');
  assert.equal(M.stateForMessage({ st: 'done', appr: [{ status: 'pending' }] }), 'waiting', 'an approval is waiting for the owner');
  assert.equal(M.stateForMessage({ st: 'done', q: { q: 'Which day?' } }), 'waiting', 'an open question');
  assert.equal(M.stateForMessage({ st: 'done', q: { q: 'Which day?' }, qDone: true }), 'idle', 'answered');
  assert.equal(M.stateForMessage({ st: 'done', cx: { name: 'Gmail' } }), 'waiting', 'a connect card');
  assert.equal(M.stateForMessage({ st: 'done', cx: { name: 'Gmail', done: 'skip' } }), 'idle');
  assert.equal(M.stateForMessage({ st: 'done', appr: [{ status: 'done' }] }), 'idle', 'finished history rests');
});

test('UI-15.1: markup for every pose: state, label, still, small size, badge', () => {
  assert.deepEqual([...M.STATES], ['idle', 'greeting', 'thinking', 'reading', 'searching', 'working', 'waiting', 'success', 'error']);
  for (const st of M.STATES) {
    const h = M.html(st, { size: 32 });
    assert.match(h, new RegExp(`data-state="${st}"`));
    assert.match(h, /role="img"/);
    assert.match(h, new RegExp(`aria-label="Chief, ${M.STATE_TEXT[st]}"`), 'says what Chief is doing, not just "Chief"');
    assert.match(h, /<svg[^>]*viewBox="0 0 280 280"/);
  }
  assert.match(M.html('idle', { still: true }), /data-still/);
  assert.doesNotMatch(M.html('idle'), /data-still/);
  assert.match(M.html('idle', { size: 18 }), /data-sm/, 'the small head (no whiskers) at 24px and under');
  assert.doesNotMatch(M.html('idle', { size: 32 }), /data-sm/);
  assert.match(M.html('idle', { variant: 'full', size: 88 }), /viewBox="0 0 280 340"/);
  const deco = M.html('thinking', { label: false });
  assert.match(deco, /aria-hidden="true"/);
  assert.doesNotMatch(deco, /role="img"/, 'next to the word "Chief" it is decoration');
  assert.match(M.html('idle', { chief: true }), /data-chief/);
  assert.ok(M.html('<b>', {}).includes('data-state="idle"'), 'an unknown state falls back to idle and nothing is injected');
  assert.doesNotMatch(M.html('idle', { label: '"><script>' }), /<script>/, 'a label is escaped');
});

test('UI-15.1: animation CSS only moves transform and opacity, and every pose has rules', () => {
  const css = M.CSS;
  const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})+)\s*\}/g)];
  assert.ok(frames.length >= 12, 'found ' + frames.length + ' keyframes');
  for (const [, name, body] of frames) {
    for (const decl of body.matchAll(/\{([^{}]*)\}/g)) for (const d of decl[1].split(';')) {
      const prop = d.split(':')[0].trim(); if (!prop) continue;
      assert.ok(prop === 'transform' || prop === 'opacity', `@keyframes ${name} animates "${prop}" (only transform/opacity: compositor-only, no layout)`);
    }
  }
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/, 'reduced motion is honoured');
  assert.match(css, /\.cm\[data-still\][^{]*\{[^}]*animation:\s*none/, 'a still avatar never runs a loop');
  for (const st of M.STATES) assert.match(css, new RegExp(`\\.cm\\[data-state="${st}"\\]`), `rules for ${st}`);
  assert.match(css, /\.cm-paused/, 'loops pause while the tab is hidden');
});

test('UI-15.1: light and dark each define their own tokens, with literal colours that stay readable', () => {
  assert.match(M.CSS, /:root\s*\{[^}]*--cm-fur:#[0-9A-Fa-f]{6}/, 'dark (the default) tokens');
  assert.match(M.CSS, /:root\[data-theme="light"\]\s*\{[^}]*--cm-fur:#[0-9A-Fa-f]{6}/, 'light tokens');
  for (const theme of ['dark', 'light']) {
    const t = M.TOKENS[theme];
    for (const k of ['fur', 'face', 'ink', 'tile', 'ok', 'err']) assert.match(t[k], /^#[0-9A-Fa-f]{6}$/, `${theme}.${k} is a literal hex`);
    // non-text graphics need 3:1 (WCAG 1.4.11)
    assert.ok(ratio(t.ink, t.face) >= 3, `${theme}: eyes and nose on the face ${ratio(t.ink, t.face).toFixed(1)}`);
    assert.ok(ratio(t.face, t.tile) >= 3, `${theme}: face on the tile ${ratio(t.face, t.tile).toFixed(1)}`);
    assert.ok(ratio(t.fur, t.tile) >= 3, `${theme}: fur on the tile ${ratio(t.fur, t.tile).toFixed(1)}`);
    assert.ok(ratio(t.ok, t.face) >= 3 && ratio(t.err, t.face) >= 3, `${theme}: success / error badge colours on the badge face`);
    assert.ok(M.CSS.includes(t.tile) && M.CSS.includes(t.fur), `${theme} tokens are the ones in the CSS`);
  }
});
