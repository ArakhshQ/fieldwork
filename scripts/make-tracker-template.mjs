// Builds public/internship-tracker.xlsx, the Excel version of the tracker template on
// /internship-application-tracker. Run: node scripts/make-tracker-template.mjs
// No dependencies: an .xlsx is a zip of a few XML files, written here uncompressed.
import { crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const COLUMNS = [
  ['Organization', 26],
  ['Role or program', 30],
  ['Link', 34],
  ['Location', 18],
  ['Deadline', 13],
  ['Status', 13],
  ['Date applied', 13],
  ['Contact', 24],
  ['Follow up on', 13],
  ['Version sent', 16],
  ['Notes', 40],
];
const STATUSES = ['Saved', 'Preparing', 'Applied', 'Interview', 'Offer', 'Closed'];
const DATE_COLUMNS = new Set([4, 6, 8]);
const EXAMPLES = [
  ['Example Hospital', 'Research intern', 'https://example.org/job', 'Boston, MA', '2027-02-01', 'Preparing', '', '', '', '', 'Delete this row'],
  ['Example City Parks Office', 'Summer intern', 'https://example.org/parks', 'Denver, CO', '2027-03-15', 'Applied', '2027-01-20', 'Parks director', '2027-01-29', 'Resume v2', 'Delete this row'],
];
const ROWS = 500;
// Second sheet: a log of hours, for internships that need them signed off or counted for credit.
const HOURS = [
  ['Date', 13],
  ['Start', 10],
  ['End', 10],
  ['Hours', 9],
  ['What I worked on', 48],
  ['Supervisor', 22],
  ['Signed off', 12],
];
const HOURS_EXAMPLE = ['2027-06-07', '9:00', '17:00', '7.5', 'Orientation, lab safety training, first read of the project papers (delete this row)', 'Dr. Example', ''];

const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const col = (i) => String.fromCharCode(65 + i);
/** Excel counts days from 30 December 1899. */
const serial = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000);
const cell = (r, c, v, style, dates = DATE_COLUMNS) =>
  v === '' ? (style ? `<c r="${col(c)}${r}" s="${style}"/>` : '') : dates.has(c) && r > 1 ? `<c r="${col(c)}${r}" s="2"><v>${serial(v)}</v></c>` : `<c r="${col(c)}${r}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t>${xml(v)}</t></is></c>`;

const last = col(COLUMNS.length - 1);
const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${COLUMNS.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${DATE_COLUMNS.has(i) ? ' style="2"' : ''}/>`).join('')}</cols>
<sheetData><row r="1">${COLUMNS.map(([name], c) => cell(1, c, name, 1)).join('')}</row>${EXAMPLES.map((row, i) => `<row r="${i + 2}">${row.map((v, c) => cell(i + 2, c, v, 0)).join('')}</row>`).join('')}</sheetData>
<autoFilter ref="A1:${last}${ROWS}"/>
<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Status" error="Pick one of: ${STATUSES.join(', ')}" sqref="F2:F${ROWS}"><formula1>"${STATUSES.join(',')}"</formula1></dataValidation></dataValidations>
</worksheet>`;

const hoursDates = new Set([0]);
const hoursSheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${HOURS.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${hoursDates.has(i) ? ' style="2"' : ''}/>`).join('')}</cols>
<sheetData><row r="1">${HOURS.map(([name], c) => cell(1, c, name, 1, hoursDates)).join('')}</row><row r="2">${HOURS_EXAMPLE.map((v, c) => (c === 3 ? `<c r="D2"><v>${v}</v></c>` : cell(2, c, v, 0, hoursDates))).join('')}</row><row r="${ROWS + 2}"><c r="C${ROWS + 2}" s="1" t="inlineStr"><is><t>Total</t></is></c><c r="D${ROWS + 2}" s="1"><f>SUM(D2:D${ROWS + 1})</f></c></row></sheetData>
</worksheet>`;

const files = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Applications" sheetId="1" r:id="rId1"/><sheet name="Hours log" sheetId="2" r:id="rId3"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F2A44"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': sheet,
  'xl/worksheets/sheet2.xml': hoursSheet,
};

// A zip with every file stored as it is (no compression): local headers, then the directory.
const parts = [];
const directory = [];
let offset = 0;
for (const [name, text] of Object.entries(files)) {
  const data = Buffer.from(text, 'utf8');
  const file = Buffer.from(name, 'utf8');
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(20, 4);
  head.writeUInt16LE(0x0800, 6); // names are UTF-8
  head.writeUInt16LE(0, 8);
  head.writeUInt16LE(0, 10);
  head.writeUInt16LE(0x21, 12); // a fixed date (1 January 1980), so the file is the same on every run
  head.writeUInt32LE(crc32(data), 14);
  head.writeUInt32LE(data.length, 18);
  head.writeUInt32LE(data.length, 22);
  head.writeUInt16LE(file.length, 26);
  parts.push(head, file, data);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  head.copy(entry, 8, 6, 30); // flags to name length, the same bytes as in the local header
  entry.writeUInt32LE(offset, 42);
  directory.push(entry, file);
  offset += head.length + file.length + data.length;
}
const dir = Buffer.concat(directory);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(Object.keys(files).length, 8);
end.writeUInt16LE(Object.keys(files).length, 10);
end.writeUInt32LE(dir.length, 12);
end.writeUInt32LE(offset, 16);
const out = new URL('../public/internship-tracker.xlsx', import.meta.url);
writeFileSync(out, Buffer.concat([...parts, dir, end]));
console.log(`Wrote ${out.pathname} (${offset + dir.length + end.length} bytes)`);
