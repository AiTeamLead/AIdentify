// CRM-XLSX: the CRM upload takes an Excel (.xlsx) file as well as a CSV. The page unzips it in the browser (no dependency) and sends the
// first sheet through the same preview and upload as a CSV. The file here is built by hand: shared strings, numeric phone cells, an empty
// row and a second sheet that must be ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { startServer } from './helpers.mjs';

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => { try { return p && fs.existsSync(p); } catch { return false; } });
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }
const PW = 'Tr1ckyHorse#Blue92';

function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, text, store] of files) {
    const raw = Buffer.from(text, 'utf8'), data = store ? raw : zlib.deflateRawSync(raw), nm = Buffer.from(name), crc = zlib.crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(store ? 0 : 8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(store ? 0 : 8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const SHARED = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Name</t></si><si><t>Mobile number</t></si><si><t>Asha Rao</t></si><si><r><t>Ben </t></r><r><t>Cole</t></r></si><si><t>Email</t></si><si><t>ben@x.test</t></si></sst>';
const SHEET1 = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
  + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>4</v></c></row>'
  + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9876543210</v></c></row>'
  + '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="C3" t="s"><v>5</v></c></row>'
  + '<row r="4"></row>'
  + '<row r="5"><c r="A5" t="inlineStr"><is><t>Chitra, Nair</t></is></c><c r="B5"><v>9.8111222330E9</v></c></row>'
  + '</sheetData></worksheet>';
const SHEET2 = SHEET1.replace('Asha', 'SHOULD NOT APPEAR');

test('an .xlsx is read in the browser and goes through the same preview and upload as a CSV', { skip: (!EXE || !pw) && 'no browser', timeout: 180000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const post = async (p, body, token) => (await fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
  try {
    const mail = 'crm-xlsx@example.com';
    const A = (await post('/api/auth/signup', { email: mail, name: 'Owner', password: PW })).token;
    await post('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, A);
    await post('/api/clinic/role', { role: 'marketing' }, A);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(([tok, m]) => { try { localStorage.setItem('aaas_clinic_token', tok); localStorage.setItem('aaas_tour:' + m, 'done'); localStorage.setItem('aaas_chief_tip:' + m, 'done'); localStorage.setItem('as_theme', 'light'); sessionStorage.setItem('aaas_view', 'crm'); } catch (e) { /* storage blocked */ } }, [A, mail]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.base + '/clinic');
    const skip = page.locator('[data-act=ch-skip]');
    await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => { /* not shown */ });
    await page.locator('[data-act=up-open]').click();
    const xlsx = zip([['[Content_Types].xml', '<Types/>'], ['xl/sharedStrings.xml', SHARED], ['xl/worksheets/sheet1.xml', SHEET1], ['xl/worksheets/sheet2.xml', SHEET2, true]]);
    await page.locator('[data-up-file]').setInputFiles({ name: 'leads.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx });
    await page.getByText('leads: 3 rows').waitFor();
    assert.equal(await page.getByText('SHOULD NOT APPEAR').count(), 0, 'only the first sheet is read');
    await page.locator('[data-up-consent]').check();
    await page.getByRole('button', { name: /^Add 3 to my CRM/ }).click();
    await page.getByText('3 added to your CRM').waitFor();
    const people = (await (await fetch(s.base + '/api/clinic', { headers: { authorization: 'Bearer ' + A } })).json()).patients;
    const by = (n) => people.find((p) => p.name === n);
    assert.equal(by('Asha Rao').phone.replace(/\D/g, ''), '919876543210', 'a numeric phone cell keeps its digits');
    assert.equal(by('Ben Cole').email, 'ben@x.test', 'rich-text cells are joined');
    assert.equal(by('Chitra, Nair').phone.replace(/\D/g, ''), '919811122233', 'a phone stored as 9.811122233E9 is restored');
    assert.equal(by('Asha Rao').source, 'Upload: leads');
    // an .xlsx that is not an xlsx says so
    await page.locator('[data-act=up-open]').click();
    await page.locator('[data-up-file]').setInputFiles({ name: 'bad.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a zip file at all, just text') });
    await page.getByText(/does not look like an Excel/).waitFor();
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); await s.stop(); }
});
