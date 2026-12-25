import JSZip from 'jszip';

/**
 * Synthetic payer roster workbook, shaped like real ones: a Read Me tab, a roster tab with a
 * section row, a header row (shared strings), a note row with a formula, pre-styled blank rows,
 * a dropdown, a hidden lookup tab, and an Excel table. No real data.
 */
export const HEADERS = [
  'Comments', '*Contracting Contact Name', '* Tax ID (9 chars)', '* Group - Type 2 NPI', '* First Name', 'Middle Initial (1 Char)',
  '* Last Name', '* Date of Birth', '* Social Security Number', "* Is this the provider's Primary Location? (Y/N)",
  '* Street Address', '* City', '* Zipcode  (5 or 9 Digits)', 'Has the provider attested with Medicaid?  (Y/N)',
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const L = (i: number) => String.fromCharCode(65 + i);

export const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="0"/><fonts count="1"><font><sz val="11"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="0" applyFont="1"/><xf fontId="0" applyFont="1"/></cellXfs></styleSheet>';

export async function makeRosterXlsx(opts: { table?: boolean; prefix?: string } = {}): Promise<Uint8Array> {
  const p = opts.prefix ?? '';
  const zip = new JSZip();
  const strings = ['Instructions', 'Only list providers you are adding.', 'A: Contact', 'B: Provider', ...HEADERS, 'Please do not submit a full roster.', 'Y', 'N'];
  const si = (s: string) => strings.indexOf(s);
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>${opts.table ? '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>' : ''}</Types>`);
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  const ns = p ? `xmlns:${p.slice(0, -1)}="http://schemas.openxmlformats.org/spreadsheetml/2006/main"` : 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${p}workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><${p}sheets><${p}sheet name="Read Me" sheetId="1" r:id="rId1"/><${p}sheet name="Roster &amp; Locations" sheetId="2" r:id="rId2"/><${p}sheet name="Lists" sheetId="3" state="hidden" r:id="rId3"/></${p}sheets><${p}calcPr calcId="191029"/></${p}workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
  zip.file('xl/styles.xml', STYLES_XML);
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s, i) => (i === 1 ? `<si><r><t>Only list </t></r><r><rPr><b/></rPr><t>providers you are adding.</t></r><rPh sb="0" eb="1"><t>X</t></rPh></si>` : `<si><t xml:space="preserve">${esc(s)}</t></si>`)).join('')}</sst>`);
  const sheet = (body: string, extra = '', cols = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${p}worksheet ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><${p}dimension ref="A1:N6"/>${cols}<${p}sheetData>${body}</${p}sheetData>${extra}</${p}worksheet>`;
  zip.file('xl/worksheets/sheet1.xml', sheet(`<${p}row r="1"><${p}c r="A1" t="s"><${p}v>0</${p}v></${p}c></${p}row><${p}row r="2"><${p}c r="A2" t="s"><${p}v>1</${p}v></${p}c></${p}row>`));
  const header = HEADERS.map((h, i) => `<${p}c r="${L(i)}2" s="1" t="s"><${p}v>${si(h)}</${p}v></${p}c>`).join('');
  const blank = (r: number) => `<${p}row r="${r}" spans="1:14">${HEADERS.map((_, i) => `<${p}c r="${L(i)}${r}" s="2"/>`).join('')}<${p}c r="O${r}"><${p}f>IF(E${r}="","",1)</${p}f><${p}v></${p}v></${p}c></${p}row>`;
  zip.file('xl/worksheets/sheet2.xml', sheet(
    `<${p}row r="1"><${p}c r="A1" t="inlineStr"><${p}is><${p}t>Version 1</${p}t></${p}is></${p}c><${p}c r="B1" t="s"><${p}v>2</${p}v></${p}c><${p}c r="E1" t="s"><${p}v>3</${p}v></${p}c></${p}row>`
    + `<${p}row r="2">${header}</${p}row>`
    + `<${p}row r="3"><${p}c r="A3" t="s"><${p}v>${si('Please do not submit a full roster.')}</${p}v></${p}c><${p}c r="E3" t="str"><${p}f>CONCATENATE("Rows: ",COUNTA(E4:E99))</${p}f><${p}v>Rows: 0</${p}v></${p}c></${p}row>`
    + blank(4) + blank(5) + `<${p}row r="6"><${p}c r="G6"><${p}f>1+1</${p}f><${p}v>2</${p}v></${p}c></${p}row>`,
    `<${p}mergeCells count="1"><${p}mergeCell ref="B1:D1"/></${p}mergeCells><${p}dataValidations count="1"><${p}dataValidation type="list" sqref="J4:J999"><${p}formula1>Lists!$A$1:$A$2</${p}formula1></${p}dataValidation></${p}dataValidations>${opts.table ? `<${p}tableParts count="1"><${p}tablePart r:id="rId1"/></${p}tableParts>` : ''}`,
    `<${p}cols><${p}col min="1" max="14" width="18" style="2" customWidth="1"/></${p}cols>`,
  ));
  zip.file('xl/worksheets/sheet3.xml', sheet(`<${p}row r="1"><${p}c r="A1" t="s"><${p}v>${si('Y')}</${p}v></${p}c></${p}row><${p}row r="2"><${p}c r="A2" t="s"><${p}v>${si('N')}</${p}v></${p}c></${p}row>`));
  if (opts.table) {
    zip.file('xl/worksheets/_rels/sheet2.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>');
    zip.file('xl/tables/table1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Roster" displayName="Roster" ref="A2:N5"><autoFilter ref="A2:N5"/><tableColumns count="14">${HEADERS.map((h, i) => `<tableColumn id="${i + 1}" name="${esc(h)}"/>`).join('')}</tableColumns></table>`);
  }
  return zip.generateAsync({ type: 'uint8array' });
}
