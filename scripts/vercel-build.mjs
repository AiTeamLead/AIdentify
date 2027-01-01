// Vercel build: copy only the public pages into public/ so Vercel serves just these as static files.
// Without this, Vercel would also serve lib/, docs/, .env.example and everything else in the repo as plain files.
// The serverless function (api/index.js) still bundles lib/ on its own.
import fs from 'node:fs';
import { applyPriceTokens } from '../lib/pricing.js';
const OUT = 'public';
const PAGES = ['index.html', 'home.html', 'setup.html', 'settings.html', 'board.html', 'waitlist.html', 'landing-v2.html', 'home-3d.html', 'white-label.html', 'clinic.html', 'pricing.html', 'privacy.html', 'terms.html', 'data-deletion.html'];
const ASSETS = ['landing-v2.css', 'landing-v2.js', 'clinic-theme.css', 'home.css', 'home.js'];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const p of PAGES) {
  const body = p === 'landing-v2.html' ? applyPriceTokens(fs.readFileSync(p, 'utf8')) : fs.readFileSync(p);
  fs.writeFileSync(`${OUT}/${p}`, body);
}
for (const p of ASSETS) fs.copyFileSync(p, `${OUT}/${p}`);
fs.copyFileSync('lib/onboarding-rules.js', `${OUT}/onboarding-rules.js`); // the onboarding page loads the same rules the server enforces
fs.copyFileSync('lib/funnel-embed-client.js', `${OUT}/funnel.js`); // FUN-1: the embed line for owners' websites
fs.writeFileSync(`${OUT}/funnel-ping`, 'aidentify-funnels');
fs.copyFileSync('lib/chief-mascot-client.js', `${OUT}/chief-mascot.js`); // Chief's face: the owner app and the Chief chat load this one file
fs.copyFileSync('lib/home-meerkats-client.js', `${OUT}/home-meerkats.js`); // the meerkat crew on the home page
fs.copyFileSync('brand/favicon.ico', `${OUT}/favicon.ico`);
// one clinic page per industry (/Realestate, /Institute, …), generated from the packs so new packs get a URL too
const { PACK_PATHS } = await import('../lib/clinic-packs.js');
for (const p of Object.values(PACK_PATHS)) if (p !== '/clinic') { fs.mkdirSync(`${OUT}${p}`, { recursive: true }); fs.copyFileSync('clinic.html', `${OUT}${p}/index.html`); }
for (const d of ['logos', 'assets', 'brand']) if (fs.existsSync(d)) fs.cpSync(d, `${OUT}/${d}`, { recursive: true, filter: (s) => !/README\.md$/.test(s) });
if (fs.existsSync('zips')) { fs.mkdirSync(`${OUT}/zips`); for (const z of fs.readdirSync('zips')) if (/^[a-z-]+\.zip\.txt$/.test(z)) fs.copyFileSync(`zips/${z}`, `${OUT}/zips/${z}`); }
// "/" is the public home page; Sign in opens /clinic (the owner sign-in). The workplace app is /app (Bot Mode frames /app?bot=1).
fs.writeFileSync(`${OUT}/app.html`, fs.readFileSync('index.html'));
fs.writeFileSync(`${OUT}/index.html`, fs.readFileSync('home.html'));
for (const p of ['why-aidentify', 'benefits', 'how-it-works', 'who-its-for', 'features', 'faq']) {
  fs.mkdirSync(`${OUT}/${p}`, { recursive: true });
  fs.copyFileSync('home.html', `${OUT}/${p}/index.html`);
}
// Landing project (aidentify.vercel.app): v2 is the home page. v1 stays at /v1 (waitlist.html).
if (process.env.AIDENTIFY_SITE === 'landing') fs.writeFileSync(`${OUT}/index.html`, applyPriceTokens(fs.readFileSync('landing-v2.html', 'utf8')));
console.log('public/:', fs.readdirSync(OUT).join(', '));
