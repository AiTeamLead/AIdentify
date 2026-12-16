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

// ---------- UI-15.2: the Chief chat (index.html) ----------
const app = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';

test('UI-15.2: the chat loads the mascot by an absolute path and every Chief avatar goes through chiefFace()', () => {
  assert.match(app, /<script src="\/chief-mascot\.js"><\/script>\s*<script src="\/agent-catalog\.js">/, 'absolute path, before the page script (Vercel serves pack pages from sub-folders)');
  for (const old of ['wp-av', 'wp-orb', 'wp-chiefav']) assert.doesNotMatch(app, new RegExp(`<span class="${old}" aria-hidden="true">\\$\\{ic\\('orbit'`), `the old ${old} orbit glyph is only the fallback inside chiefFace()`);
  assert.match(app, /function chiefFace\(state,size,o\)\{[^\n]*if\(window\.ChiefMascot\)return ChiefMascot\.html\([^\n]*return `<span class="\$\{o\.fb\|\|'wp-av'\}" aria-hidden="true">\$\{ic\('orbit'/, 'falls back to the old glyph when the file did not load, so the page still works');
  assert.match(app, /chiefFace\(wpChiefCur,32,\{chief:true\}\)/, 'chat header');
  assert.match(app, /chiefFace\(wpGreeted\?'idle':\(wpGreeted=true,'greeting'\),80,\{full:true/, 'welcome hero greets once, then rests (a re-render must not replay the greeting)');
  assert.match(app, /chiefFace\(wpChiefCur,52,\{chief:true,fb:'wp-chiefav'/, 'sidebar tile');
  assert.match(app, /const live=m\.st==='thinking'\|\|m\.id===wpFresh;[^\n]*\n\s*return[^\n]*chiefFace\([^\n]*still:!live/, 'only the answer being written moves; history is still');
});

test('UI-15.2: live updates flip an attribute and never rebuild the avatar; agent chats keep their typing dots', () => {
  assert.match(app, /function wpStream\(m\)\{const el=\$\('#wpm-'\+m\.id\+' \.wp-b'\)/, 'the 900 ms poll rewrites only the text body, not the avatar beside it');
  assert.match(app, /wpStream\(m\);wpChief\(window\.ChiefMascot\?ChiefMascot\.stateForSteps\(j\.run\.steps\|\|\[\]\):'thinking'\)/, 'the poll maps the live steps to a pose');
  assert.match(app, /wpFresh=m\.id;wpPaint\(m\);wpChiefDone\(m\);/, 'the finished answer plays done / waiting / error once');
  assert.match(app, /window\.ChiefMascot&&m\.ag==null\?'':'<div class="wp-typing"/, 'an agent chat (not Chief) still shows the dots');
  const fn = app.slice(app.indexOf('function wpChief(state)'), app.indexOf('function wpChief(state)') + 200);
  assert.match(fn, /ChiefMascot\.setAll\(state\);ChiefMascot\.broadcast\(state\)/);
});

test('UI-15.2 in a real browser: Chief thinks while the answer is pending, the same avatar node survives the live polls, then it rests',
  { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
    const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', AI_MOCK_DELAY_MS: '3000' });
    const browser = await pw.chromium.launch({ executablePath: EXE });
    const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
    try {
      const mail = 'mascot@example.com';
      const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
      await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, A);
      await post('/api/clinic/role', { role: 'dental' }, A);
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
      await ctx.addInitScript((m) => { try { localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); } catch (e) { /* ignore */ } }, mail);
      const page = await ctx.newPage();
      await page.goto(s.base + '/clinic'); await page.fill('input[name=email]', mail); await page.fill('#auth-password', PW); await page.click('form[data-act=auth] button[type=submit]');
      await page.locator('#botFrame:not([hidden])').waitFor({ timeout: 10000 });
      const fr = page.frameLocator('#botFrame');
      await fr.locator('#wpIn').waitFor({ timeout: 10000 });
      assert.equal(await fr.locator('.wp-hello .cm[data-variant="full"]').count(), 1, 'the welcome screen shows the mascot, not the orbit glyph');
      assert.equal(await fr.locator('.wp-hello .wp-orb').count(), 0);
      const frame = page.frames().find((x) => x !== page.mainFrame() && /\/app/.test(x.url()));
      const av = await sendHello(fr, frame);
      assert.equal(await av.getAttribute('data-state'), 'thinking', 'pending answer = thinking');
      assert.equal(await av.getAttribute('data-still'), null, 'the answer being written is the one that moves');
      await frame.evaluate(() => { document.querySelector('.wp-m.bot .cm').__same = 1; }); // tag the node
      await page.waitForTimeout(2200); // two or more 900 ms polls rewrite .wp-b meanwhile
      const same = await frame.evaluate(() => { const n = document.querySelector('.wp-m.bot .cm'); return !!(n && n.__same && n.isConnected); });
      assert.ok(same, 'the avatar node was not rebuilt by the live polls (a rebuild would restart its animation every 900 ms)');
      await fr.locator('.wp-m.bot .cm[data-state="success"], .wp-m.bot .cm[data-state="idle"]').first().waitFor({ timeout: 15000 });
      await expect_state(frame, 'idle', 6000);
      assert.equal(await frame.evaluate(() => document.querySelector('.wp-m.bot .cm').hasAttribute('data-still')), true, 'history rests: no loop left running');
    } finally { await browser.close(); await s.stop(); }
  });

async function expect_state(frame, want, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await frame.evaluate(() => document.querySelector('.wp-m.bot .cm')?.getAttribute('data-state'));
    if (st === want) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail('Chief did not return to ' + want);
}

// PRE-EXISTING app quirk, not part of UI-15: on a fresh account the first save after Send can come back 409 (stale rev left by the startup PUT burst); the page then reloads the server copy and the message just sent disappears. Send again when that happens, so these tests are about the mascot, not about that sync race.
async function sendHello(fr, frame) {
  const av = fr.locator('.wp-m.bot .cm').last();
  for (let attempt = 0; attempt < 4; attempt++) {
    await frame.waitForFunction(() => { const g = document.querySelector('#wpGo'); return g && !g.disabled; }, null, { timeout: 15000 });
    await fr.locator('#wpIn').fill('hello Chief');
    await fr.locator('#wpGo').click();
    if (await av.waitFor({ timeout: 2500 }).then(() => true, () => false)) break;
  }
  await av.waitFor({ timeout: 2000 });
  return av;
}

// ---------- UI-15.3: the owner app (clinic.html) ----------
const clinic = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');

test('UI-15.3: the owner app draws Chief through chiefIcon() and keeps the old robot only as the fallback', () => {
  assert.match(clinic, /<script src="\/chief-mascot\.js"><\/script>/, 'absolute path: pack pages are served from /Realestate/ etc. on Vercel');
  assert.doesNotMatch(clinic, /\$\{ROBOT\}/, 'no call site draws the old robot directly any more');
  assert.match(clinic, /const ROBOT_FALLBACK = '<svg class="robot"/, 'the old drawing survives for when the file did not load');
  assert.match(clinic, /function chiefIcon\(size\) \{ return window\.ChiefMascot \? ChiefMascot\.html\(chiefCur, \{ size, chief: true, label: false \}\) : ROBOT_FALLBACK; \}/);
  const uses = clinic.match(/\$\{chiefIcon\(\d+\)\}/g) || [];
  assert.equal(uses.length, 4, 'sidebar Ask Chief, floating button, panel header, Meet Chief card: ' + uses.join(' '));
  assert.match(clinic, /class="side-chief[^"]*" type="button" data-act="chief-mini"[^>]*>\$\{chiefIcon\(\d+\)\}<span>Ask Chief<\/span>/);
});

test('UI-15.3: the mirrored state only comes from the Chief panel frame, checked when the message arrives', () => {
  assert.match(clinic, /e\.origin === location\.origin && e\.data && e\.data\.type === 'chief-state'/, 'same origin only');
  const h = clinic.slice(clinic.indexOf("type === 'chief-state'"), clinic.indexOf("type === 'chief-state'") + 400);
  assert.match(h, /document\.querySelector\('#chiefMini iframe'\)/, 'the frame is looked up now, never cached: render() rebuilds the page');
  assert.match(h, /e\.source === \w+\.contentWindow/, 'and the sender must be that frame');
  assert.match(h, /ChiefMascot\.STATES\.includes\(/, 'only known poses are applied');
  assert.doesNotMatch(clinic + fs.readFileSync(FILE, 'utf8'), /postMessage\([^)]*,\s*['"]\*['"]\)/, "never postMessage to '*'");
});

test('UI-15.3 in a real browser: the Ask Chief button mirrors the Chief panel; a message from anywhere else is ignored',
  { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
    const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', AI_MOCK_DELAY_MS: '3000' });
    const browser = await pw.chromium.launch({ executablePath: EXE });
    const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
    try {
      const mail = 'mirror@example.com';
      const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
      await post('/api/clinic/profile', { biz: 'Smile Dental', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families nearby'], final: true }, A);
      await post('/api/clinic/role', { role: 'dental' }, A);
      for (const theme of ['dark', 'light']) {
        const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
        await ctx.addInitScript(([tok, m, t]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', t); sessionStorage.setItem('aaas_view', 'dash'); } catch (e) { /* ignore */ } }, [A, mail, theme]);
        const page = await ctx.newPage();
        await page.goto(s.base + '/clinic');
        const skip = page.locator('[data-act=ch-skip]');
        await skip.waitFor({ timeout: 4000 }).then(() => skip.click()).catch(() => { /* not shown */ });
        await page.locator('.side .side-chief').waitFor({ timeout: 10000 });
        assert.equal(await page.locator('.side .side-chief .cm').count(), 1, theme + ': the sidebar button wears the mascot, not the robot');
        assert.equal(await page.locator('.side .side-chief .robot').count(), 0);
        assert.equal(await page.locator('.side .side-chief .cm').getAttribute('data-state'), 'idle');
        await page.locator('.side .side-chief').click();
        const fr = page.frameLocator('#chiefMini iframe');
        await fr.locator('#wpIn').waitFor({ timeout: 10000 });
        assert.equal(await page.locator('#chiefMini header .cm').count(), 1, 'the panel header wears it too');
        const frame = page.frames().find((x) => x !== page.mainFrame() && /\/app/.test(x.url()));
        await sendHello(fr, frame);
        await page.locator('.side .side-chief .cm[data-state="thinking"]').waitFor({ timeout: 5000 }); // mirrored from the frame while the answer is pending
        // a message that is not from the Chief frame must change nothing
        await page.evaluate(() => window.postMessage({ type: 'chief-state', state: 'error' }, location.origin));
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.side .side-chief .cm').getAttribute('data-state'), 'thinking', theme + ': the parent page cannot fake Chief\'s state');
        await page.locator('.side .side-chief .cm[data-state="idle"]').waitFor({ timeout: 15000 }); // and it settles back when the answer is in
        await ctx.close();
      }
    } finally { await browser.close(); await s.stop(); }
  });
