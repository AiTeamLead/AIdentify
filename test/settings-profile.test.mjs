// UI-12 / ACC-1: theme switch lives in Settings; Settings › Profile shows the account, last sign-in, sign out, delete account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startServer } from './helpers.mjs';

const clinic = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');

test('UI-12: no theme button in the app chrome; theme is chosen in Settings › Profile', () => {
  const botSwitch = clinic.slice(clinic.indexOf('function botSwitch('), clinic.indexOf('function withTools('));
  assert.doesNotMatch(botSwitch, /theme/i, 'botSwitch renders only Bot Mode');
  assert.doesNotMatch(clinic, /theme-toggle|\.theme-sw/);
  const profile = clinic.slice(clinic.indexOf('function setProfile('), clinic.indexOf('function setPrivacy('));
  assert.match(profile, /data-act="theme-set"/);
  assert.match(profile, /Appearance/);
});

test('ACC-1: Profile is a Settings tab with sign-in info, sign out and delete account; Privacy no longer holds delete account', () => {
  assert.match(clinic, /\['profile', 'Profile'\], \['business', 'Business profile'\]/);
  const profile = clinic.slice(clinic.indexOf('function setProfile('), clinic.indexOf('function setPrivacy('));
  for (const t of ['Last sign-in', 'Signed in with', 'Email', 'data-act="logout"', 'data-act="wipe-account"']) assert.ok(profile.includes(t), t);
  const privacy = clinic.slice(clinic.indexOf('function setPrivacy('), clinic.indexOf('// ---- first-visit product tour'));
  assert.doesNotMatch(privacy, /wipe-account/);
  assert.match(privacy, /data-act="wipe"/, 'delete my data stays in Privacy & data');
});

test('ACC-1: /api/auth/me reports last sign-in, how, and whether there is a password; delete works for password and email-code accounts', async () => {
  const s = await startServer();
  try {
    const email = 'owner-prof@example.com', pw = 'Str0ng-Passw0rd!x';
    const before = Date.now();
    const su = await s.api('/api/auth/signup', { email, name: 'Profile Owner', password: pw });
    assert.equal(su.status, 200, JSON.stringify(su.d));
    const li = await s.api('/api/auth/login', { email, password: pw });
    const me = await s.api('/api/auth/me', undefined, li.d.token);
    assert.equal(me.status, 200);
    assert.equal(me.d.user.email, email);
    assert.equal(me.d.user.hasPassword, true);
    assert.equal(me.d.user.lastMethod, 'password');
    assert.ok(me.d.user.last >= before && me.d.user.joined >= before - 1000);
    assert.equal(me.d.user.hash, undefined, 'the hash is never sent');

    // wrong password refuses; right password deletes; the token stops working
    const bad = await s.api('/api/auth/delete', { password: 'nope-nope-nope' }, li.d.token);
    assert.equal(bad.status, 400);
    const del = await s.api('/api/auth/delete', { password: pw }, li.d.token);
    assert.equal(del.status, 200, JSON.stringify(del.d));
    assert.equal((await s.api('/api/auth/me', undefined, li.d.token)).status, 401);

    // email-code account (no password): needs the typed email
    const em = 'codeuser@example.com';
    assert.equal((await s.api('/api/auth/email/start', { email: em })).status, 200);
    const code = (s.log().match(new RegExp('Sign-in code for ' + em + ': (\\d{6})')) || [])[1];
    assert.ok(code, 'sign-in code printed to the server log');
    const v = await s.api('/api/auth/email/verify', { email: em, code });
    assert.equal(v.status, 200, JSON.stringify(v.d));
    const me2 = await s.api('/api/auth/me', undefined, v.d.token);
    assert.equal(me2.d.user.hasPassword, false);
    assert.equal(me2.d.user.lastMethod, 'email-code');
    assert.equal((await s.api('/api/auth/delete', { password: 'anything' }, v.d.token)).status, 400);
    assert.equal((await s.api('/api/auth/delete', { confirm_email: 'someone-else@example.com' }, v.d.token)).status, 400);
    assert.equal((await s.api('/api/auth/delete', { confirm_email: ' ' + em.toUpperCase() + ' ' }, v.d.token)).status, 200);
    assert.equal((await s.api('/api/auth/me', undefined, v.d.token)).status, 401);
  } finally { await s.stop(); }
});

test('ACC-1: sign out ends the session', async () => {
  const s = await startServer();
  try {
    const email = 'out-prof@example.com', pw = 'Str0ng-Passw0rd!x';
    await s.api('/api/auth/signup', { email, name: 'Out Owner', password: pw });
    const li = await s.api('/api/auth/login', { email, password: pw });
    assert.equal((await s.api('/api/auth/logout', {}, li.d.token)).status, 200);
    assert.equal((await s.api('/api/auth/me', undefined, li.d.token)).status, 401);
  } finally { await s.stop(); }
});
