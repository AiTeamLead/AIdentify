// Generates docs/ARCHITECTURE.md: the module and test index agents read before touching the code.
// Nothing here is hand-written prose about a module: every description is the file's own header comment,
// so the map cannot drift from the code. Run `npm run map` after adding or renaming a module.
// A new lib/*.js file that is not in AREAS below is listed under "Unassigned" instead of being dropped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // fileURLToPath: the repo path may contain spaces
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Product areas. A script cannot infer these, so they are declared once, here.
// Keep a module in the area whose feature it serves; shared infrastructure goes in platform.
const AREAS = [
  ['shared', 'Shared with the browser', 'Imported by the server **and** fetched by the pages (`/onboarding-rules.js`, `/agent-catalog.js`, `/xlsx-reader.js`, `/wa-signup.js`, `/chief-mascot.js`, `/home-meerkats.js`). These must stay browser-safe: no `node:` imports, ever.',
    ['onboarding-rules', 'agent-catalog', 'xlsx-client', 'wa-signup-client', 'chief-mascot-client', 'home-meerkats-client']],
  ['platform', 'Platform', 'Storage, tenancy, auth, settings, logging and the HTTP layer. Imported from everywhere.',
    ['backend', 'db', 'tenancy', 'text', 'bin', 'obs', 'logbuf', 'crash-guard', 'placeholders', 'settings', 'settings-api', 'platform', 'platform-sql', 'aikeys', 'authx', 'pwreset', 'llm', 'public', 'web']],
  ['owner', 'Owner app (the SMB product)', 'Everything behind `clinic.html`, served at `/clinic`, `/Marketing`, `/Realestate`, … One layout; only the pack changes.',
    ['clinic', 'clinic-packs', 'clinic-payments', 'clinic-visit', 'clinic-whatsapp', 'onboarding-chat', 'onboarding-script', 'flow', 'flow-realestate', 'festivals', 'frontdesk', 'campaigns']],
  ['chief', 'Chief / Workplace / Bot Mode', 'The agent side behind `index.html` (`/app`): what an agent is, what it may do, and how it runs.',
    ['cos', 'orchestrator', 'workflows', 'playbooks', 'factory', 'skills', 'rules', 'intent', 'freech']],
  ['tools', "Chief's tools (`lib/tools/`)", 'One tool per file, split out of `lib/orchestrator.js`. `tools/registry.js` is the one place that knows every tool a run can use; `risk` on each tool is what makes the approval rule testable.',
    ['tools/registry', 'tools/util', 'tools/apps', 'tools/browser', 'tools/comms', 'tools/connect', 'tools/control', 'tools/customers', 'tools/delegate', 'tools/inbox', 'tools/marketing', 'tools/memory', 'tools/skills', 'tools/social', 'tools/web']],
  ['comms', 'Conversations', 'Messages in and out: inbox, email, WhatsApp, Slack, and the per-customer history.',
    ['inbox', 'inbox-reply', 'channels', 'mailer', 'ses', 'ses-sender', 'mail-presets', 'whatsapp-cloud', 'whatsapp-signup', 'whatsapp-templates', 'wa-triage', 'slack', 'timeline', 'activity', 'customer-activity']],
  ['growth', 'Leads and outreach', 'Finding businesses, scoring them, and working the pipeline.',
    ['leads', 'leadsource', 'biz-enrich', 'google-places', 'outreach', 'engage', 'groups', 'social', 'tracking']],
  ['connectors', 'Connectors', 'Third-party toolkits. Composio managed sign-in, or an account\'s own OAuth app.',
    ['connectors', 'composio', 'composio-account', 'composio-catalog', 'composio-triggers', 'clinic-connectors']],
  ['browser', 'Browser agents', 'The real browser an agent drives, locally or remotely.',
    ['browser', 'remote-browser', 'xbrowser', 'browse-intent', 'live', 'liveapps']],
  ['media', 'Media and funnels', 'Images, uploads, lead funnels and documents.',
    ['media', 'media-tunnel', 'funnels', 'funnel-embed-client', 'social-images', 'invoice-doc']],
  ['approvals', 'Approvals', 'Rule 7: nothing leaves the business without approval. Every outbound action lands here first.',
    ['approvals', 'appr-store']],
  ['money', 'Plans, credits and agency', 'What an account may spend, and the reseller surface.',
    ['agency', 'billing', 'pricing', 'credits', 'usage', 'waitlist']],
];

// First run of `//` lines in the file (it may sit under an import). That comment is the module's description.
function header(src) {
  const lines = src.split(/\r?\n/).slice(0, 30);
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('//')) { out.push(t.replace(/^\/+\s?/, '')); continue; }
    if (out.length) break; // the block ended
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
const sentence = (s, n = 240) => {
  if (!s) return '';
  const cut = s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…';
  return cut.replace(/\|/g, '\\|');
};

// Imports, static and dynamic: backend.js reaches most of lib through `await import('./x.js')`, and
// lib/tools/* reaches the rest through '../x.js'. Resolve each one against the importing file's own folder.
const IMPORT = /(?:from|import\()\s*'(\.[^']+\.js)'/g;

// lib/ has subfolders now (lib/tools/), so walk it. Keys are paths under lib/ without .js: "clinic", "tools/util".
const walk = (rel = '') => fs.readdirSync(path.join(ROOT, 'lib', rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  .flatMap((e) => (e.isDirectory() ? walk(path.posix.join(rel, e.name)) : e.name.endsWith('.js') ? [path.posix.join(rel, e.name)] : []));
const libFiles = walk();
const mods = new Map();
for (const f of libFiles) {
  const name = f.replace(/\.js$/, ''), src = read(`lib/${f}`);
  mods.set(name, { name, file: `lib/${f}`, desc: header(src), deps: new Set(), bytes: Buffer.byteLength(src) });
}
for (const m of mods.values()) {
  const from = path.posix.dirname(m.name); // "." at the top of lib/, "tools" inside it
  for (const hit of read(m.file).matchAll(IMPORT)) {
    const target = path.posix.normalize(path.posix.join(from, hit[1])).replace(/\.js$/, '');
    if (target !== m.name && mods.has(target)) m.deps.add(target);
  }
}
const inDegree = new Map([...mods.keys()].map((k) => [k, 0]));
for (const m of mods.values()) for (const d of m.deps) inDegree.set(d, inDegree.get(d) + 1);

const assigned = new Set(AREAS.flatMap(([, , , files]) => files));
const unassigned = [...mods.keys()].filter((n) => !assigned.has(n));
const missing = [...assigned].filter((n) => !mods.has(n));

// Tests: the header comment says what the file covers, which is what the version-numbered names do not.
function testIndex(dir, match) {
  return fs.readdirSync(path.join(ROOT, dir)).filter(match).sort().map((f) => {
    const src = read(`${dir}/${f}`);
    const cases = [...src.matchAll(/\b(?:it|test)\(\s*(['"`])(.+?)\1/g)].map((m) => m[2]);
    return { file: `${dir}/${f}`, name: f, desc: header(src), cases };
  });
}
const tests = testIndex('test', (f) => f.endsWith('.test.mjs'));
const e2e = testIndex('test/e2e', (f) => f.endsWith('.mjs') && f !== 'run.mjs' && f !== 'bench.mjs');

const kb = (n) => (n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');
const L = [];
L.push('<!-- Generated by `npm run map` (scripts/map.mjs). Do not edit by hand: every description below is the');
L.push('     source file\'s own header comment, so editing here is lost on the next run. Fix the file instead. -->');
L.push('# Architecture map');
L.push('');
L.push(`${mods.size} server modules, ${tests.length} test files. Regenerate with \`npm run map\`.`);
L.push('');
L.push('## How a request is served');
L.push('');
L.push('```');
L.push('browser → server.js            local: static pages + the routes below');
L.push('        → api/index.js         Vercel: every /api/*, /p/*, /t/*, /c/*, /book/* request');
L.push('            → lib/backend.js   handle() — the single router for all of the above');
L.push('                → lib/<area>   the module that owns the feature (this file)');
L.push('                    → lib/db.js + lib/tenancy.js   one key-value row per account per concern');
L.push('```');
L.push('');
L.push('- **Pages are single files with no build step.** `clinic.html` is the owner app, `index.html` is the workplace app. Both are large; grep them, never read them whole.');
L.push('- **Field rules live in `lib/onboarding-rules.js` only.** The page loads it as `/onboarding-rules.js` and the server imports the same file. Never copy a rule into a page.');
L.push('- **Industry packs never branch layout.** `lib/clinic-packs.js` changes labels, suggestions and sample rows; the screens stay identical.');
L.push('- **Nothing leaves the business without approval** (`lib/approvals.js` → `lib/appr-store.js`), and every send writes an audit entry.');
L.push('');
if (unassigned.length) {
  L.push('> [!WARNING]');
  L.push(`> Unassigned modules: ${unassigned.map((n) => '`' + n + '`').join(', ')}. Add each to \`AREAS\` in \`scripts/map.mjs\`.`);
  L.push('');
}
if (missing.length) {
  L.push('> [!WARNING]');
  L.push(`> \`AREAS\` lists modules that no longer exist: ${missing.map((n) => '`' + n + '`').join(', ')}.`);
  L.push('');
}
L.push('## Most depended-upon modules');
L.push('');
L.push('Change these carefully: the count is how many other modules import them.');
L.push('');
L.push('| Module | Imported by | What it is |');
L.push('| --- | --- | --- |');
for (const [name, n] of [...inDegree].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
  L.push(`| \`lib/${name}.js\` | ${n} | ${sentence(mods.get(name).desc, 110)} |`);
}
L.push('');
L.push('## Modules by area');
L.push('');
for (const [, title, blurb, files] of AREAS) {
  const have = files.filter((f) => mods.has(f));
  if (!have.length) continue;
  L.push(`### ${title}`);
  L.push('');
  L.push(blurb);
  L.push('');
  L.push('| Module | Size | In | What it does |');
  L.push('| --- | --- | --- | --- |');
  for (const f of have) {
    const m = mods.get(f);
    L.push(`| \`lib/${f}.js\` | ${kb(m.bytes)} | ${inDegree.get(f)} | ${sentence(m.desc)} |`);
  }
  L.push('');
}
if (unassigned.length) {
  L.push('### Unassigned');
  L.push('');
  L.push('Not yet placed in an area. Add them to `AREAS` in `scripts/map.mjs`.');
  L.push('');
  L.push('| Module | Size | In | What it does |');
  L.push('| --- | --- | --- | --- |');
  for (const f of unassigned) L.push(`| \`lib/${f}.js\` | ${kb(mods.get(f).bytes)} | ${inDegree.get(f)} | ${sentence(mods.get(f).desc)} |`);
  L.push('');
}
L.push('## Test index');
L.push('');
L.push('`npm test` runs every file below (~4 minutes). One file: `node --test test/<name>.test.mjs`.');
L.push('Names like `v2151` are historical — the description is what the file actually covers.');
L.push('');
L.push('| Test | Cases | Covers |');
L.push('| --- | --- | --- |');
for (const t of tests) L.push(`| \`${t.name}\` | ${t.cases.length} | ${sentence(t.desc) || '_no header comment_'} |`);
L.push('');
if (e2e.length) {
  L.push('### Browser end-to-end (`npm run e2e`)');
  L.push('');
  L.push('Needs Playwright and a real browser, so these are not part of `npm test`.');
  L.push('');
  L.push('| Test | Covers |');
  L.push('| --- | --- |');
  for (const t of e2e) L.push(`| \`${t.file}\` | ${sentence(t.desc) || '_no header comment_'} |`);
  L.push('');
}
const noHeader = [...mods.values()].filter((m) => !m.desc).map((m) => m.file)
  .concat(tests.filter((t) => !t.desc).map((t) => t.file));
if (noHeader.length) {
  L.push('## Files with no header comment');
  L.push('');
  L.push('These are invisible in the map above. Add a `//` line saying what the file is for.');
  L.push('');
  for (const f of noHeader) L.push(`- \`${f}\``);
  L.push('');
}

fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'ARCHITECTURE.md'), L.join('\n') + '\n', 'utf8');
console.log(`docs/ARCHITECTURE.md: ${mods.size} modules, ${tests.length} tests, ${e2e.length} e2e`);
if (unassigned.length) console.warn('Unassigned modules (add to AREAS): ' + unassigned.join(', '));
if (missing.length) console.warn('AREAS lists missing modules: ' + missing.join(', '));
if (noHeader.length) console.warn(`${noHeader.length} file(s) have no header comment: ` + noHeader.join(', '));
