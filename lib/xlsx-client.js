// Browser side: read the first sheet of an .xlsx file and hand back CSV text, so the CRM upload takes Excel files through the same
// preview and upload path as a CSV. An .xlsx is a zip of XML files; the browser unzips it (DecompressionStream) and this reads the
// shared strings and the first worksheet. No dependency, nothing is sent anywhere until the owner confirms the upload.
// Served at /xlsx-reader.js. Also usable from Node (tests) when globalThis has DecompressionStream and DOMParser.
(function () {
  const MAX_BYTES = 8 * 1024 * 1024, MAX_ROWS = 5000;
  const u16 = (v, o) => v.getUint16(o, true), u32 = (v, o) => v.getUint32(o, true);
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const v = new DataView(buf), n = v.byteLength;
    let eocd = -1;
    for (let i = n - 22; i >= Math.max(0, n - 65557); i--) if (u32(v, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('That does not look like an Excel (.xlsx) file.');
    const count = u16(v, eocd + 10); let p = u32(v, eocd + 16);
    const files = {};
    for (let k = 0; k < count; k++) {
      if (u32(v, p) !== 0x02014b50) break;
      const method = u16(v, p + 10), csize = u32(v, p + 20), nlen = u16(v, p + 28), xlen = u16(v, p + 30), clen = u16(v, p + 32), off = u32(v, p + 42);
      const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    const read = async (name) => {
      const f = files[name]; if (!f) return null;
      const lh = f.off, start = lh + 30 + u16(v, lh + 26) + u16(v, lh + 28);
      const raw = new Uint8Array(buf, start, f.csize);
      const data = f.method === 0 ? raw : f.method === 8 ? await inflate(raw) : null;
      if (!data) throw new Error('This Excel file uses a compression this page cannot read. Save it as CSV and upload that.');
      return new TextDecoder().decode(data);
    };
    return { names: Object.keys(files), read };
  }
  const colOf = (ref) => { let n = 0; for (const ch of String(ref || '').replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return Math.max(0, n - 1); };
  const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  async function toCsv(file) {
    if (!file || file.size > MAX_BYTES) throw new Error('That Excel file is too large (up to 8 MB).');
    const z = await unzip(await file.arrayBuffer());
    const sheetName = z.names.filter((x) => /^xl\/worksheets\/sheet\d+\.xml$/.test(x)).sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10))[0];
    if (!sheetName) throw new Error('No sheet found in that Excel file.');
    const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
    const strings = [];
    const sst = await z.read('xl/sharedStrings.xml');
    if (sst) for (const si of parse(sst).getElementsByTagName('si')) strings.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    const doc = parse(await z.read(sheetName)), rows = [];
    for (const row of doc.getElementsByTagName('row')) {
      if (rows.length >= MAX_ROWS + 1) break;
      const cells = [];
      for (const c of row.getElementsByTagName('c')) {
        const t = c.getAttribute('t') || '', vEl = c.getElementsByTagName('v')[0], v = vEl ? vEl.textContent : '';
        let val = '';
        if (t === 's') val = strings[Number(v)] || '';
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'str' || t === 'e') val = v;
        else val = /e/i.test(v) && Number.isFinite(Number(v)) ? Number(v).toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 6 }) : v;
        cells[colOf(c.getAttribute('r'))] = String(val).trim();
      }
      if (cells.some((x) => x)) rows.push(Array.from(cells, (x) => x || ''));
    }
    if (rows.length < 2) throw new Error('The first sheet needs a header row and at least one person.');
    return rows.map((r) => r.map(csvCell).join(',')).join('\n');
  }
  const api = { toCsv };
  if (typeof window !== 'undefined') window.XlsxReader = api;
  if (typeof globalThis !== 'undefined') globalThis.XlsxReader = api;
})();
