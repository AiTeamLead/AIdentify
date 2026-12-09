// UI-13: dark mode is warm (brown-black surfaces, cream text, ember accent), the same palette on all three dark surfaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tok = (block, name) => (block.match(new RegExp('(?:^|[;{\\s])' + name + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];

const theme = read('clinic-theme.css');
const dark = theme.match(/:root \{([\s\S]*?)\n\}/)[1];

test('clinic-theme.css dark tokens are the warm ember palette', () => {
  const want = { '--bg': '#151110', '--card': '#1E1916', '--side': '#110D0B', '--ink': '#F7EBDD', '--muted': '#BFAE9E', '--faint': '#8F7F70', '--primary': '#F59A3C', '--primary-d': '#FFB466', '--solid': '#F07818', '--solid-h': '#F59A3C', '--solid-contrast': '#1A0E08' };
  for (const [k, v] of Object.entries(want)) assert.equal((tok(dark, k) || '').toUpperCase(), v.toUpperCase(), k);
  assert.match(dark, /--line: rgba\(247, 235, 221, \.09\)/);
  assert.match(dark, /--glow: rgba\(240, 120, 24, \.16\)/);
});

test('no cool zinc or violet is left in the dark blocks or the dark-only rules', () => {
  const idx = read('index.html'), set = read('settings.html');
  const idxDark = idx.slice(idx.indexOf(':root{--ink:'), idx.indexOf(':root[data-theme="light"]{'));
  const setDark = set.slice(set.indexOf(':root{--ink:'), set.indexOf(':root[data-theme=light]{'));
  const cool = /#09090B|#101013|#0C0C0F|#FAFAFA|#A1A1AA|#71717A|#9B87FF|#B9A9FF|#7C5CFF|#6d5efc|#f5f5f5|#e4e4e7|rgba\((124|155), ?(92|135), ?255/i;
  for (const [name, blk] of [['clinic-theme.css', dark], ['index.html', idxDark], ['settings.html', setDark]]) assert.doesNotMatch(blk, cool, name + ' dark tokens');
  const clinic = read('clinic.html'), css = clinic.slice(clinic.indexOf('<style>'), clinic.indexOf('</style>'));
  assert.doesNotMatch(css, /#9B87FF|#B9A9FF|#7C5CFF|rgba\(10,10,14|rgba\((124,92,255|155,135,255)/i, 'clinic.html styles');
});

test('/app and settings use the same dark surfaces as the owner app', () => {
  const idx = read('index.html'), set = read('settings.html');
  const i = idx.slice(idx.indexOf(':root{--ink:'), idx.indexOf(':root[data-theme="light"]{'));
  const s = set.slice(set.indexOf(':root{--ink:'), set.indexOf(':root[data-theme=light]{'));
  assert.equal(tok(i, '--page'), '#151110'); assert.equal(tok(i, '--bg'), '#1E1916'); assert.equal(tok(i, '--ink'), '#F7EBDD'); assert.equal(tok(i, '--mute'), '#BFAE9E');
  assert.equal(tok(s, '--bg'), '#151110'); assert.equal(tok(s, '--card'), '#1E1916'); assert.equal(tok(s, '--ink'), '#F7EBDD'); assert.equal(tok(s, '--mute'), '#BFAE9E');
});

test('contrast: cream on brown-black, muted text and ember buttons stay readable (WCAG)', () => {
  const t = (k) => tok(dark, k);
  assert.ok(contrast(t('--ink'), t('--bg')) >= 7, 'ink on page');
  assert.ok(contrast(t('--ink'), t('--card')) >= 7, 'ink on card');
  assert.ok(contrast(t('--muted'), t('--card')) >= 4.5, 'muted on card');
  assert.ok(contrast(t('--faint'), t('--card')) >= 3, 'faint on card (hints only)');
  assert.ok(contrast(t('--primary'), t('--card')) >= 4.5, 'ember links on card');
  assert.ok(contrast(t('--solid-contrast'), t('--solid')) >= 4.5, 'text on ember button');
  assert.ok(contrast(t('--solid-contrast'), t('--solid-h')) >= 4.5, 'text on ember button, hover');
});

test('light (cream) theme is untouched', () => {
  const light = theme.match(/:root\[data-theme="light"\] \{([\s\S]*?)\}/)[1];
  for (const [k, v] of Object.entries({ '--bg': '#FBF8EF', '--card': '#FFFCF6', '--ink': '#2E2C2A', '--solid': '#33312F', '--primary': '#5B4BE8' })) assert.equal((tok(light, k) || '').toUpperCase(), v, k);
});
