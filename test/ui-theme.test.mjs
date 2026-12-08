// UI restyle (Composio-style): font, type scale, theme default (login dark, signed-in app light, saved choice wins), nav unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('theme tokens: Plus Jakarta Sans with Inter fallback, one small type scale, no Geist', () => {
  const css = read('clinic-theme.css');
  assert.match(css, /family=Plus\+Jakarta\+Sans/);
  assert.match(css, /--font: "Plus Jakarta Sans", Inter/);
  for (const t of ['--fs-xs', '--fs-sm', '--fs-base: 13.5px', '--fs-h1: 20px', '--radius: 10px', '--r-ctl: 8px', '--ctl-h: 32px', '--field-h: 34px']) assert.ok(css.includes(t), 'token ' + t);
  assert.doesNotMatch(css, /Geist/);
  assert.doesNotMatch(read('clinic.html'), /Geist/);
});

test('owner app: login and app open in cream (light), a saved choice always wins (UI-8)', () => {
  const html = read('clinic.html');
  // before first paint
  assert.match(html, /localStorage\.getItem\('as_theme'\);document\.documentElement\.dataset\.theme=\(t==='light'\|\|t==='dark'\)\?t:'light'\}/);
  // on every render (covers sign-in, sign-out and the cross-tab storage event)
  assert.match(html, /function applyTheme\(\) \{[\s\S]{0,300}\(t === 'light' \|\| t === 'dark'\) \? t : 'light';/);
  assert.match(html, /function render\(\) \{\s*applyTheme\(\);/);
  // the toggle still stores the explicit choice
  assert.match(html, /localStorage\.setItem\('as_theme', next\)/);
});

test('sign-in form keeps its hooks; nav keeps the same 9 items, each with an icon', () => {
  const html = read('clinic.html');
  assert.match(html, /<form class="panel stack" data-act="auth">/);
  assert.match(html, /href="\/api\/auth\/google\/start\?next=clinic"/);
  const nav = html.match(/const NAV = \[(.*?)\];/)[1];
  const ids = [...nav.matchAll(/\['(\w+)',/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['dash', 'front', 'crm', 'outreach', 'social', 'billing', 'approvals', 'skills', 'settings']);
  const icons = html.match(/const NAV_ICON = \{([\s\S]*?)\n\};/)[1];
  for (const id of ids) assert.ok(new RegExp('\\n  ' + id + ': \'').test('\n' + icons), 'icon for ' + id);
});

test('the design layer keeps the mobile rules it would otherwise override', () => {
  const html = read('clinic.html');
  const layer = html.slice(html.indexOf('Composio-style design layer'), html.indexOf('</style>'));
  assert.match(layer, /@media \(max-width:800px\) \{[\s\S]*\.side \{ width:auto;/);
  assert.match(layer, /@media \(max-width:800px\) \{[\s\S]*font-size:16px;/, 'inputs stay 16px on phones so iOS does not zoom');
});

test('/app (Workplace, Chief, Bot Mode): same font and theme rule as the owner app', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /Geist/);
  assert.match(html, /--sans:'Plus Jakarta Sans','Inter'/);
  assert.doesNotMatch(html, /<html[^>]*data-theme="dark"/, 'no hard-coded dark default');
  // no saved choice means light (this page is only reached signed in); a saved choice wins
  assert.match(html, /const t=localStorage\.getItem\('as_theme'\);document\.documentElement\.dataset\.theme=\(t==='light'\|\|t==='dark'\)\?t:'light'/);
  assert.match(html, /const theme=\(\)=>ST\.get\('as_theme'\)\|\|'light';/);
  assert.match(html, /UI-5: Composio-style restyle/);
});

// UI-6.1: Tavily-style cream (yellow-tinted surfaces, warm charcoal text and buttons, warm borders). Light mode only.
const CREAM = { page: '#FBF8EF', card: '#FFFCF6', side: '#F8F4E9', field: '#FFFDF8', chip: '#F3EFE4', ink: '#2E2C2A', muted: '#5C5955', faint: '#6E6A63', line: '#E8E4DA', solid: '#33312F' };
const tok = (block, name) => (block.match(new RegExp('(?:^|[;{\\s])' + name + ':\\s*(#[0-9a-fA-F]{3,6})')) || [])[1];
const checkTokens = (where, block, want) => { for (const [name, v] of Object.entries(want)) assert.equal((tok(block, name) || '').toUpperCase(), v, where + ' ' + name); };

test('UI-6 / UI-6.1: owner app light theme is Tavily-style cream, not white or cool grey', () => {
  const light = read('clinic-theme.css').match(/:root\[data-theme="light"\] \{([\s\S]*?)\}/)[1];
  checkTokens('clinic-theme.css', light, { '--bg': CREAM.page, '--card': CREAM.card, '--side': CREAM.side, '--field': CREAM.field, '--ink': CREAM.ink, '--muted': CREAM.muted, '--faint': CREAM.faint, '--line': CREAM.line, '--line-strong': '#D9D4C7', '--solid': CREAM.solid, '--solid-h': '#4A4846', '--solid-contrast': CREAM.card });
  assert.match(light, /--shadow: 0 1px 2px rgba\(11, 9, 7, \.05\)/, 'warm shadow');
  assert.doesNotMatch(light, /#FFFFFF|#FAFAFA|#09090B|rgba\(9, 9, 11/i, 'no pure white, cool zinc or cool shadow left in light mode');
  // dark mode keeps its tokens
  const dark = read('clinic-theme.css').match(/:root \{([\s\S]*?)\}/)[1];
  checkTokens('dark', dark, { '--bg': '#09090B', '--card': '#101013', '--ink': '#FAFAFA' });
});

test('UI-6 / UI-6.1: Chief / Bot Mode (/app) and Groups board use the same cream', () => {
  const app = read('index.html');
  const appLight = app.match(/:root\[data-theme="light"\]\{([\s\S]*?)\}/)[1];
  checkTokens('index.html', appLight, { '--bg': CREAM.card, '--page': CREAM.page, '--ink': CREAM.ink, '--mute': CREAM.muted, '--mute2': CREAM.faint, '--line': CREAM.line, '--bd': '#E2DDD1', '--accent': CREAM.solid, '--dark': CREAM.solid, '--soft': CREAM.chip, '--pv': CREAM.chip, '--v': CREAM.chip, '--b': CREAM.chip, '--i': CREAM.chip, '--t': CREAM.chip, '--gr': CREAM.chip });
  assert.doesNotMatch(appLight, /#fff;|#ffffff|#fafafa|#f4f4f5|#0a0a0a/i, 'no white, zinc chips or pure black left in /app light mode');
  assert.doesNotMatch(app, /src="\/board\.html"[^>]*background:#fff/, 'Groups frame is not painted white');
  const board = read('board.html').match(/:root \{([^}]*)\}/)[1];
  checkTokens('board.html', board, { '--bg': CREAM.page, '--card': CREAM.card, '--ink': CREAM.ink, '--mute': CREAM.muted, '--line': CREAM.line });
});

test('UI-8: the public home page stays dark but warm (colour only)', () => {
  const css = read('home.css');
  const root = css.match(/:root \{([\s\S]*?)\}/)[1];
  assert.match(root, /color-scheme: dark;/);
  for (const [k, v] of Object.entries({ '--bg': '#12110F', '--bg-2': '#1C1A17', '--fg': '#F6F1E7', '--muted': '#B8B0A3', '--faint': '#948C80', '--line': 'rgba(246,241,231,.09)', '--grid': 'rgba(246,241,231,.055)' })) {
    assert.ok(root.includes(k + ': ' + v + ';'), 'home.css ' + k + ' should be ' + v);
  }
  assert.doesNotMatch(css, /#07070A|#121218|#101016|#111117|rgba\(255, ?255, ?255|rgba\(20, ?18, ?30|#fff\b/i, 'no cool neutral or pure white left');
  assert.match(read('home.html'), /<meta name="theme-color" content="#12110F">/);
});
