// Class lists from Excel or PDF: pick out each student's index number and name.
// Uses loadScript, openPdf and JSZIP from generate.js.

// SheetJS, from its own site (the copy on npm is out of date). Only loaded for old .xls files.
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

// A token that could be an index number: has 3+ digits and is not an email, date or phone number.
const looksLikeIndex = (t) =>
  t.length >= 4 && t.length <= 30 && (t.match(/\d/g) || []).length >= 3 &&
  !t.includes('@') && !/^(19|20)\d\d$/.test(t) && !/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/.test(t) && !/^(\+|0\d{9}$)/.test(t);
const looksLikeName = (t) => /\p{L}{2}/u.test(t) && !/[\d@]/.test(t);

// One line of text, such as "3  10234567  MENSAH, Ama".
function studentFromLine(line) {
  const words = line.split(/[\s,;|]+/).filter(Boolean);
  const index = words.filter(looksLikeIndex).sort((a, b) => b.length - a.length)[0];
  if (!index) return null;
  const name = words.filter((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w) && !/^(mr|mrs|ms|miss|m|f|male|female)\.?$/i.test(w)).join(' ');
  return looksLikeName(name) ? `${index}, ${name}` : null;
}

// Spreadsheet rows (arrays of cell text). Uses the column headings when there are any.
function studentsFromRows(rows) {
  const headingFor = [/index/i, /(student|admission)\s*(id|no|number)/i, /matric|reg(istration)?\b|reference/i, /^id$/i];
  const isName = (h) => /name/i.test(h) && !/user|course|programme|program|school|department|father|mother|guardian/i.test(h);
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const heads = rows[r].map((c) => String(c ?? '').trim());
    const indexAt = headingFor.map((re) => heads.findIndex((h) => re.test(h))).find((i) => i >= 0);
    const nameAt = heads.flatMap((h, i) => (isName(h) ? [i] : []));
    if (indexAt === undefined || !nameAt.length) continue;
    return rows.slice(r + 1).map((row) => {
      const index = String(row[indexAt] ?? '').replace(/\s+/g, '');
      const name = nameAt.map((i) => String(row[i] ?? '').replace(/[,;\t]+/g, ' ').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
      return index && name ? `${index}, ${name}` : null;
    }).filter(Boolean);
  }
  return rows.map((row) => studentFromLine(row.filter((c) => c != null).join('  '))).filter(Boolean);
}

async function readXlsxRows(file) {
  if (!window.JSZip) await loadScript(JSZIP);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = async (name) => (zip.files[name] ? new DOMParser().parseFromString(await zip.files[name].async('string'), 'application/xml') : null);
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];

  // The first sheet in the workbook's own order.
  const book = await xml('xl/workbook.xml');
  const rels = await xml('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw new Error('That Excel file could not be read.');
  const id = all(book, 'sheet')[0]?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = all(rels, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target') || 'worksheets/sheet1.xml';
  const sheet = await xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  if (!sheet) throw new Error('That Excel file could not be read.');

  const strings = await xml('xl/sharedStrings.xml');
  const text = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const shared = strings ? all(strings, 'si').map(text) : [];
  const column = (ref) => [...ref.replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

  return all(sheet, 'row').map((row) => {
    const cells = [];
    all(row, 'c').forEach((c, k) => {
      const kind = c.getAttribute('t');
      const v = all(c, 'v')[0]?.textContent ?? '';
      let value = kind === 's' ? shared[Number(v)] : kind === 'inlineStr' ? text(c) : v;
      if (!kind && /e\+/i.test(value)) value = String(Number(value)); // long numbers stored as 1.02E+7
      const ref = c.getAttribute('r');
      cells[ref ? column(ref) : k] = value;
    });
    return Array.from(cells, (x) => x ?? '');
  });
}

async function readXlsRows(file) {
  if (!window.XLSX) await loadScript(SHEETJS);
  const book = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const sheet = book.Sheets[book.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '', blankrows: false }).map((row) => row.map(String));
}

async function readPdfLines(file) {
  const lines = [];
  await openPdf(file, (items) => {
    // Words on the same height belong to the same line.
    const rows = [];
    for (const item of items.filter((i) => i.str.trim())) {
      const y = item.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 3);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push(item);
    }
    rows.sort((a, b) => b.y - a.y);
    for (const row of rows) lines.push(row.items.sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str).join(' '));
  });
  return lines;
}

// Returns the class list as "index, name" lines, or the file's own text for CSV.
async function readClassFile(file) {
  const name = file.name.toLowerCase();
  if (/\.(csv|txt)$/.test(name)) return file.text();
  if (!/\.(xlsx|xls|pdf)$/.test(name)) throw new Error('Choose an Excel, PDF or CSV file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('That file is over 15 MB. Save a smaller copy, or paste the list.');
  let students;
  try {
    students = name.endsWith('.pdf')
      ? (await readPdfLines(file)).map(studentFromLine).filter(Boolean)
      : studentsFromRows(await (name.endsWith('.xls') ? readXlsRows(file) : readXlsxRows(file)));
  } catch (e) {
    throw new Error(/Excel|internet/.test(e.message) ? e.message : 'That file could not be read. It may be damaged or password protected.');
  }
  if (!students.length) throw new Error('No index numbers with names were found. A scanned or photographed list cannot be read, so paste it instead.');
  return students.join('\n');
}
