// CRM-UPLOAD: the CRM takes a contact file (CSV). It previews what the file would do (new, already there, no contact detail, opted out),
// and adds the people only after the owner confirms they agreed to be messaged. The confirmation is stored on each contact and in the upload log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

const PW = 'Upload-pass-123!';
const CSV = ['Name,Mobile number,Email ID', 'Asha Rao,98765 43210,asha@x.test', 'Ben Cole,,ben@x.test', 'Asha Again,+91 98765 43210,', 'No Contact,,', 'Chitra,98111 22233,'].join('\n');

test('preview counts what a file would do; upload needs the consent tick, then adds contacts with source and consent', { timeout: 120000 }, async () => {
  const s = await startServer({ AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  try {
    const A = (await s.api('/api/auth/signup', { email: 'upload@example.com', name: 'Owner', password: PW })).d.token;
    assert.equal((await s.api('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A)).status, 200);
    assert.equal((await s.api('/api/clinic/role', { role: 'marketing' }, A)).status, 200);

    const bad = await s.api('/api/clinic/contacts/preview', { csv: 'Colour,Size\nred,9' }, A);
    assert.equal(bad.status, 400); assert.match(bad.d.message, /name column/i);

    const p = await s.api('/api/clinic/contacts/preview', { csv: CSV }, A);
    assert.equal(p.status, 200, JSON.stringify(p.d));
    assert.equal(p.d.rows, 5);
    assert.equal(p.d.withPhone, 2, 'Asha and Chitra; the repeat of Asha is a duplicate');
    assert.equal(p.d.withEmail, 2); assert.equal(p.d.both, 1);
    assert.equal(p.d.duplicatesInFile, 1);
    assert.equal(p.d.errorCount, 1, 'the row with no phone or email is reported');
    assert.equal(p.d.sample[0].phone, '919876543210');
    // a preview changes nothing
    assert.equal((await s.api('/api/clinic', undefined, A)).d.patients.some((x) => x.name === 'Ben Cole'), false);

    const noTick = await s.api('/api/clinic/contacts/upload', { csv: CSV, file: 'leads.csv' }, A);
    assert.equal(noTick.status, 400); assert.equal(noTick.d.error, 'consent_needed');

    const up = await s.api('/api/clinic/contacts/upload', { csv: CSV, file: 'leads.csv', consent: true }, A);
    assert.equal(up.status, 200, JSON.stringify(up.d));
    assert.equal(up.d.patients, 3);
    const people = (await s.api('/api/clinic', undefined, A)).d.patients;
    const ben = people.find((x) => x.name === 'Ben Cole');
    assert.ok(ben, 'Ben was added');
    assert.equal(ben.source, 'Upload: leads');
    assert.equal(ben.consent.file, 'leads'); assert.equal(ben.consent.by, 'owner');
    // uploading the same file again adds nobody new
    const again = await s.api('/api/clinic/contacts/upload', { csv: CSV, file: 'leads.csv', consent: true }, A);
    assert.equal(again.status, 200); assert.equal(again.d.patients, 0); assert.ok(again.d.updated >= 3);
  } finally { await s.stop(); }
});
