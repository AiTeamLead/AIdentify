// OUT-2.3: the Outreach screen offers a channel choice, says what WhatsApp needs, and shows phone numbers for WhatsApp campaigns.
// Static checks on clinic.html: the page is one file, so a broken script would take the whole owner app down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers.mjs';

const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8');

test('the inline scripts of clinic.html still parse', () => {
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(blocks.length > 0);
  for (const code of blocks) {
    if (/^\s*import\s/m.test(code)) continue; // module blocks are checked by the browser
    assert.doesNotThrow(() => new vm.Script(code), 'a script block has a syntax error');
  }
});

test('the CRM starts the message: people are ticked or taken from the list, channels come from what each person has, and there is one prompt box', () => {
  assert.match(html, /data-act="crm-bulk"[^>]*>Message ticked people/);
  assert.match(html, /data-act="crm-bulk-all">Message everyone shown/);
  assert.match(html, /const outWiz = \(people = \[\]\) => \(\{ people, chans: \[people\.some\(\(p\) => p\.phone\) \? 'whatsapp' : '', people\.some\(\(p\) => p\.email\) \? 'email' : ''\]\.filter\(Boolean\)/, 'channels default from the contact details');
  assert.match(html, /data-out-chan="\$\{v\}" \$\{w\.chans\.includes\(v\) \? 'checked' : ''\}/, 'one checkbox per channel, so the owner can use one or both');
  assert.match(html, /data-out-in="w\.note" rows="4"/, 'one prompt box for the owner\u2019s own words');
  assert.ok(!/WhatsApp is free but unofficial/.test(html), 'the QR-era warning is gone');
  assert.ok(!/data-out-file/.test(html), 'the Outreach screen no longer takes a file: upload lives in the CRM');
});

test('Chief drafts per channel from the owner\u2019s words, and one campaign per channel is created and submitted', () => {
  assert.match(html, /api\('\/api\/outreach\/draft', \{ goal: w\.goal, note: w\.note, channel: ch \}\)/);
  assert.match(html, /api\('\/api\/outreach\/campaigns', \{ name: base0[^}]*channel: ch, subject: wa \? '' : m\.subject, body: m\.body, csv \}\)/);
  assert.match(html, /submit`, \{ \.\.\.\(wa \? \{ consent: true \} : \{\}\), \.\.\.\(startAt \? \{ startAt \} : \{\}\) \}\)/, 'WhatsApp is submitted with the consent confirmation');
  assert.match(html, /Tick the box to confirm these people agreed to receive WhatsApp messages/);
});

test('a WhatsApp campaign shows the phone column and the STOP line; the WhatsApp message is limited to 1000 characters and has no subject', () => {
  assert.match(html, /<th>\$\{d\.channel === 'whatsapp' \? 'WhatsApp number' : 'Email'\}<\/th>/);
  assert.match(html, /esc\(d\.channel === 'whatsapp' \? r\.phone : r\.email\)/);
  assert.match(html, /A \u201cReply STOP to opt out\u201d line is added automatically\./);
  assert.match(html, /data-out-msg="whatsapp\.body" rows="5" maxlength="1000"/);
  assert.match(html, /maxlength="\$\{d\.channel === 'whatsapp' \? 1000 : 5000\}"/);
  assert.match(html, /\$\{d\.channel === 'whatsapp' \? '' : `<label>Subject/);
});

test('the review panel names WhatsApp and the cap for it, and the Gmail notice does not show for WhatsApp campaigns', () => {
  assert.match(html, /WhatsApp message\$\{k\.pending === 1 \? '' : 's'\} will go out one at a time/);
  assert.match(html, /!\(OUT\.d && OUT\.d\.channel === 'whatsapp'\)/);
});

test('the CRM has an Upload contacts button that previews a file and needs the consent tick', () => {
  assert.match(html, /data-act="up-open">Upload contacts/);
  assert.match(html, /api\('\/api\/clinic\/contacts\/preview', \{ csv: u\.csv \}\)/);
  assert.match(html, /api\('\/api\/clinic\/contacts\/upload', \{ csv: u\.csv, file: u\.file, consent: true \}\)/);
  assert.match(html, /Tick the box to confirm these people agreed to be messaged\./);
});
