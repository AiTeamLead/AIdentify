// The 3D front page at /3d: served beside the home page, own assets only, and prices and sign-up links that match the live ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, ROOT } from './helpers.mjs';

const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

test('/3d serves the 3D page with every asset it names, and "/" stays the current home page', async () => {
  const s = await startServer();
  try {
    const page = await fetch(s.base + '/3d'), html = await page.text();
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(html, /<h1>Hire an AI team\.<\/h1>/);
    const files = new Set([...html.matchAll(/\/assets\/3d\/[\w.-]+/g)].map((m) => m[0]));
    files.add('/assets/3d/three.core.js'); // imported by three.module.js
    assert.ok(files.size >= 6, [...files].join());
    for (const f of files) { const r = await fetch(s.base + f); assert.equal(r.status, 200, f); if (f.endsWith('.js')) assert.match(r.headers.get('content-type'), /javascript/); }
    assert.equal((await fetch(s.base + '/assets/3d/missing.js')).status, 404);
    assert.equal(await (await fetch(s.base + '/')).text(), read('home.html'));
  } finally { await s.stop(); }
});

test('/3d uses only this site, keeps the sign-up handoff and is published by the Vercel build', () => {
  const html = read('home-3d.html');
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
  assert.match(html, /data-signup href="\/Aesthetic#signup"/);
  assert.match(html, /sessionStorage\.setItem\('aidentify_intent',JSON\.stringify\(\{prompt,email:'',at:Date\.now\(\)\}\)\)/);
  assert.match(read('home.js'), /aidentify_intent/);
  assert.match(read('scripts/vercel-build.mjs'), /'home-3d\.html'/);
  assert.ok(JSON.parse(read('vercel.json')).rewrites.some((r) => r.source === '/3d' && r.destination === '/home-3d.html'));
});
