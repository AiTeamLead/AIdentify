// Legal pages required for Meta ads and production compliance (/privacy, /terms, /data-deletion, /start).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

test('legal pages are served on production routes with no staging links', async () => {
  const s = await startServer();
  try {
    for (const [path, heading] of [
      ['/privacy', 'Privacy Policy'],
      ['/terms', 'Terms of Service'],
      ['/data-deletion', 'Delete your data'],
    ]) {
      const r = await fetch(s.base + path);
      assert.equal(r.status, 200, path + ' status');
      const html = await r.text();
      assert.ok(html.includes(heading), path + ' heading');
      assert.doesNotMatch(html, /aidentify\.vercel\.app/i, path + ' must not reference staging');
    }
    for (const [from, expected] of [
      ['/start', '/Aesthetic'],
      ['/privacy-policy', '/privacy'],
      ['/delete-data', '/data-deletion'],
    ]) {
      const r = await fetch(s.base + from, { redirect: 'manual' });
      assert.equal(r.status, 302, from + ' redirect status');
      assert.equal(r.headers.get('location'), expected, from + ' redirect target');
    }
  } finally { await s.stop(); }
});
