// Writes a small Excel file. An .xlsx is a zip of XML files; here they are stored without compression.
import { crc32 } from 'node:zlib';

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const column = (i) => (i > 25 ? column(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

function zip(files) {
  const body = [], index = [];
  let at = 0;
  for (const [name, content] of files) {
    const file = Buffer.from(name), data = Buffer.from(content);
    const head = Buffer.alloc(26); // everything both headers have in common
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(33, 8); // 1 January 1980
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(file.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(at, 10);
    body.push(Buffer.from('PK\x03\x04'), head, file, data);
    index.push(Buffer.from('PK\x01\x02\x14\x00'), head, end, file);
    at += 30 + file.length + data.length;
  }
  const list = Buffer.concat(index), last = Buffer.alloc(22);
  last.write('PK\x05\x06');
  last.writeUInt16LE(files.length, 8);
  last.writeUInt16LE(files.length, 10);
  last.writeUInt32LE(list.length, 12);
  last.writeUInt32LE(at, 16);
  return Buffer.concat([...body, list, last]);
}

/** sheets: [{ name, rows }]. The first row of each is the heading. Text stays text, so it can never be a formula. */
export function xlsx(sheets) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const top = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const cell = (v, r, c) => {
    const ref = `r="${column(c)}${r + 1}"${r ? '' : ' s="1"'}`;
    return typeof v === 'number' ? `<c ${ref}><v>${v}</v></c>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xml(v ?? '')}</t></is></c>`;
  };
  const sheet = ({ rows }) => {
    const widths = rows[0].map((_, c) => Math.min(45, Math.max(...rows.map((r) => String(r[c] ?? '').length)) + 3));
    return `${top}<worksheet xmlns="${main}"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  };
  return zip([
    ['[Content_Types].xml', `${top}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${top}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${top}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${top}<Relationships xmlns="${pack}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${top}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
  ]);
}
