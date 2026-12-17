// PLT-5: the /platform dashboard (platform.html). Two kinds of check:
//  1. the real server serves it with framing blocked and a locked-down CSP, and the page has no HTML-string sinks;
//  2. the page's own script runs in a small stand-in DOM, with fetch wired straight into the real platform routes on PostgreSQL (PGlite): sign in,
//     list, open a tenant, grant credits, suspend, read the audit log. This is NOT a browser: layout and styling are UNVERIFIED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { startServer } from './helpers.mjs';
import { skip } from './helpers-pg.mjs';
import { setup, A, B, STAFF, ROOT, PW } from './helpers-platform.mjs';
import { checkPassword } from '../lib/backend.js';
import { systemStore } from '../lib/tenancy.js';

const HTML = fs.readFileSync(new URL('../platform.html', import.meta.url), 'utf8');
const SCRIPT = HTML.match(/<script>([\s\S]*)<\/script>/)[1];

test('PLT-5: /platform is served unframed with a locked-down policy, and the page has no HTML-string sinks', async () => {
  const s = await startServer();
  try {
    const r = await fetch(s.base + '/platform');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.equal(r.headers.get('cache-control'), 'no-store');
    const csp = r.headers.get('content-security-policy');
    for (const part of ["default-src 'none'", "connect-src 'self'", "frame-ancestors 'none'", "form-action 'none'"]) assert.ok(csp.includes(part), part);
    assert.match(await r.text(), /Platform admin/);
    assert.equal((await s.api('/api/platform/tenants')).status, 501, 'a file-store server has no platform admin');
  } finally { await s.stop(); }
  assert.doesNotMatch(HTML, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|localStorage|sessionStorage/, 'account names are user-controlled: text nodes only, and the token stays in memory');
});

// ---- a stand-in DOM, just enough for the page's h() builder ----
class Node_ { }
class Text_ extends Node_ { constructor(t) { super(); this.text = t; } get textContent() { return this.text; } }
class El extends Node_ {
  constructor(tag) { super(); this.tag = tag; this.attrs = {}; this.kids = []; this.on = {}; this.parent = null; this.disabled = false; this._t = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(k, fn) { (this.on[k] ||= []).push(fn); }
  append(...n) { for (const x of n) { const c = x instanceof Node_ ? x : new Text_(String(x)); if (c.parent) c.remove(); c.parent = this; this.kids.push(c); } }
  replaceChildren(...n) { this.kids.forEach((k) => { k.parent = null; }); this.kids = []; this.append(...n); }
  remove() { if (this.parent) { this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; } }
  get dataset() { return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v])); }
  get value() { return this._v ?? this.attrs.value ?? ''; } set value(v) { this._v = v; }
  get textContent() { return this._t ?? this.kids.map((k) => k.textContent).join(' '); } set textContent(v) { this._t = null; this.kids = []; if (v) this.append(v); }
  querySelector(sel) { if (sel === 'tr:last-child') { const t = this.kids.filter((k) => k.tag === 'tr'); return t[t.length - 1] || null; } throw new Error('stub: ' + sel); }
  get children() { return this.kids.filter((k) => k instanceof El); }
  focus() {} showModal() {} close() {}
}
const all = (el, pred, out = []) => { if (el instanceof El) { if (pred(el)) out.push(el); el.kids.forEach((k) => all(k, pred, out)); } return out; };
const byText = (el, tag, text) => all(el, (e) => e.tag === tag && e.textContent.trim() === text)[0];
const fire = async (el, type, ev = { preventDefault() {}, key: 'Enter' }) => { for (const f of el.on[type] || []) await f(ev); };

async function runPage(s) {
  const root = new El('div'), body = new El('body'); let inflight = 0;
  const document = { createElement: (t) => new El(t), getElementById: () => root, body };
  const fetch = async (url, o = {}) => {
    inflight++;
    try {
      const auth = (o.headers || {}).authorization || '';
      const r = await s.call(o.method || 'GET', url, { body: o.body ? JSON.parse(o.body) : undefined, token: auth.replace(/^Bearer /, '') || undefined });
      return { ok: r.status < 400, status: r.status, json: async () => (r.status < 400 ? r.d : { error: r.d.code, message: r.d.code }) };
    } finally { inflight--; }
  };
  vm.runInNewContext(SCRIPT, { document, fetch, Node: Node_, crypto: { randomUUID: () => 'key-' + Math.random().toString(36).slice(2) + '-0000' }, Date, URL, encodeURIComponent, console });
  const idle = async () => { for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 15)); if (!inflight) { await new Promise((r) => setTimeout(r, 15)); if (!inflight) return; } } };
  const text = () => root.textContent;
  // fill the open dialog and confirm
  const confirm = async ({ amount, choice, fields = {}, reason = 'support request 77', password = PW }) => {
    const dlg = all(body, (e) => e.tag === 'dialog').pop(); assert.ok(dlg, 'a dialog is open');
    const set = (id, v) => { const i = all(dlg, (e) => e.attrs.id === id)[0]; if (i) i.value = v; };
    for (const [k, v] of Object.entries(fields)) set('f_' + k, v);
    if (choice !== undefined) set('plan', choice);
    if (amount !== undefined) set('amt', String(amount)); set('why', reason); set('pw', password);
    await fire(all(dlg, (e) => e.tag === 'form')[0], 'submit'); await idle();
    return dlg;
  };
  return { root, body, text, idle, confirm };
}

async function boot() {
  const s = await setup();
  await s.d.q(`update agentsphere_kv set v = replace(v, '"name":"Bob"', '"name":"<img src=x onerror=alert(1)>"') where k = 'as_users'`);
  const page = await runPage(s);
  return { ...s, page };
}
const wallet = async (t, e = A) => JSON.parse((await t.d.q('select v from agentsphere_kv where k = $1', ['as_credits:' + e]))[0].v);
const users = async (t) => JSON.parse((await t.d.q(`select v from agentsphere_kv where k = 'as_users'`))[0].v);

test('PLT-5: the page signs in, lists tenants, and shows account names as text, never as markup', { skip }, async () => {
  const t = await boot(); const { page } = t;
  assert.match(page.text(), /Platform admin/); assert.equal(all(page.root, (e) => e.tag === 'form').length, 1, 'the sign-in form');
  const form = all(page.root, (e) => e.tag === 'form')[0];
  all(form, (e) => e.attrs.id === 'e')[0].value = ROOT; all(form, (e) => e.attrs.id === 'p')[0].value = 'wrong-password-123';
  await fire(form, 'submit'); await page.idle();
  assert.match(page.text(), /bad_login/, 'a wrong password shows the server\'s answer (the stub passes the error code through)');
  all(form, (e) => e.attrs.id === 'p')[0].value = PW;
  await fire(form, 'submit'); await page.idle();
  assert.match(page.text(), new RegExp(A)); assert.match(page.text(), /Suspended/, 'Bob is shown as suspended');
  assert.ok(page.text().includes('<img src=x onerror=alert(1)>'), 'a hostile name is plain text');
  assert.equal(all(page.root, (e) => e.tag === 'img').length, 0, 'and no element was ever made from it');
  assert.doesNotMatch(page.text(), /scrypt|SECRETHASH|sk-secret/, 'no hash or key ever reaches the page');
});

test('PLT-5: open a tenant, grant credits, suspend and reactivate the workspace, then read it all in the audit log', { skip }, async () => {
  const t = await boot(); const { page } = t;
  const form = all(page.root, (e) => e.tag === 'form')[0];
  all(form, (e) => e.attrs.id === 'e')[0].value = ROOT; all(form, (e) => e.attrs.id === 'p')[0].value = PW;
  await fire(form, 'submit'); await page.idle();

  await fire(all(page.root, (e) => e.tag === 'tr' && e.on.click && e.textContent.includes(A))[0], 'click'); await page.idle();
  assert.match(page.text(), /Credits/); assert.match(page.text(), new RegExp(STAFF)); assert.match(page.text(), /No credit changes yet/);

  await fire(byText(page.root, 'button', 'Grant credits'), 'click');
  await page.confirm({ amount: 25 }); await page.idle();
  assert.equal((await wallet(t)).extra, 30, '5 + 25');
  assert.match(page.text(), /support request 77/, 'the ledger row shows after the change');

  await fire(byText(page.root, 'button', 'Grant credits'), 'click');
  const bad = await page.confirm({ amount: 5, password: 'wrong-password-123' });
  assert.match(bad.textContent, /reauth/, 'a wrong password keeps the dialog open and shows why'); assert.equal((await wallet(t)).extra, 30);
  bad.remove();

  await fire(byText(page.root, 'button', 'Change plan'), 'click');
  await page.confirm({ choice: 'pro' }); await page.idle();
  assert.equal((await wallet(t)).plan, 'pro', 'the plan picker changed the wallet'); assert.match(page.text(), /plan/, 'and the history shows it');

  await fire(byText(page.root, 'button', 'Suspend workspace'), 'click'); await page.confirm({}); await page.idle();
  assert.equal((await users(t))[A].suspendedBy, 'platform'); assert.equal((await users(t))[STAFF].suspended, true);
  assert.ok(byText(page.root, 'button', 'Reactivate workspace'), 'the button flips');
  await fire(byText(page.root, 'button', 'Reactivate workspace'), 'click'); await page.confirm({}); await page.idle();
  assert.equal((await users(t))[A].suspended, false);

  await fire(byText(page.root, 'button', 'Audit log'), 'click'); await page.idle();
  for (const a of ['credits_grant', 'tenant_suspend', 'tenant_reactivate', 'tenant_view']) assert.match(page.text(), new RegExp(a), a);
  await fire(byText(page.root, 'button', 'Sign out'), 'click');
  assert.match(page.text(), /Signed out/); assert.doesNotMatch(page.text(), new RegExp(A), 'nothing from the session is left on screen');
});

test('PLT-5: create a tenant, add a team login and remove it, all through the page\'s own dialogs (a temporary password shows once)', { skip }, async () => {
  const t = await boot(); const { page } = t;
  await systemStore(t.d.owner, 'seed').put('as_ag:' + A, JSON.stringify({ name: 'Desk' }), 1);
  const form = all(page.root, (e) => e.tag === 'form')[0];
  all(form, (e) => e.attrs.id === 'e')[0].value = ROOT; all(form, (e) => e.attrs.id === 'p')[0].value = PW;
  await fire(form, 'submit'); await page.idle();
  const users = async () => JSON.parse((await t.d.q("select v from agentsphere_kv where k = 'as_users'"))[0].v);
  const secret = () => all(page.body, (e) => e.attrs['data-secret'])[0];
  const done = async () => { const d = all(page.body, (e) => e.tag === 'dialog').pop(); await fire(byText(d, 'button', 'Done'), 'click'); };

  await fire(byText(page.root, 'button', 'New tenant'), 'click'); await page.idle();
  await page.confirm({ fields: { email: 'fresh@biz.test', name: 'Fresh Co' }, choice: 'pro' }); await page.idle();
  const fresh = (await users())['fresh@biz.test'];
  assert.ok(fresh, 'the tenant exists; the dialog says: ' + (all(page.body, (e) => e.tag === 'dialog').map((d) => d.textContent).join(' | '))); assert.equal(secret().textContent.length, 12); assert.equal(checkPassword(secret().textContent, fresh.hash), true, 'the password on screen is the real one');
  assert.match(page.text(), /fresh@biz.test/, 'the page opens the new tenant'); await done(); assert.equal(secret(), undefined, 'the password is gone from the page');

  await fire(byText(page.root, 'button', '\u2190 All tenants'), 'click'); await page.idle();
  await fire(all(page.root, (e) => e.tag === 'tr' && e.on.click && e.textContent.includes(A))[0], 'click'); await page.idle();
  await fire(byText(page.root, 'button', 'Add login'), 'click');
  await page.confirm({ fields: { email: 'zed@biz.test', name: 'Zed' }, choice: 'admin' }); await page.idle();
  const zed = (await users())['zed@biz.test'];
  assert.deepEqual([zed.kind, zed.agency, zed.agencyRole], ['staff', A, 'admin']); assert.equal(checkPassword(secret().textContent, zed.hash), true); await done();
  const row = () => all(page.root, (e) => e.tag === 'tr' && e.textContent.includes('zed@biz.test'))[0];
  assert.ok(row(), 'the new login is listed');
  await fire(byText(row(), 'button', 'Remove'), 'click'); await page.confirm({}); await page.idle();
  assert.equal((await users())['zed@biz.test'], undefined); assert.equal(row(), undefined, 'and it leaves the list');
});
