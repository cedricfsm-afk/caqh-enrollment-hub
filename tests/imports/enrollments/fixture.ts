import JSZip from 'jszip';
import { STYLES_XML } from '../../forms/sheet/fixture';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Small synthetic workbook. Numbers become number cells; { f, v } a formula with its saved result. */
export async function makeXlsx(sheets: Array<{ name: string; hidden?: boolean; rows: Array<Array<string | number | { f: string; v: string }>> }>, date1904 = false): Promise<Uint8Array> {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const zip = new JSZip();
  zip.file('_rels/.rels', `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<workbook ${NS} xmlns:r="${REL}"><workbookPr${date1904 ? ' date1904="1"' : ''}/><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`);
  zip.file('xl/styles.xml', STYLES_XML);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet ${NS}><sheetData>${s.rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => {
    const ref = `${String.fromCharCode(65 + x)}${y + 1}`;
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'object') return `<c r="${ref}" t="str"><f>${c.f}</f><v>${c.v}</v></c>`;
    return c ? `<c r="${ref}" t="inlineStr"><is><t>${esc(c)}</t></is></c>` : '';
  }).join('')}</row>`).join('')}</sheetData></worksheet>`));
  return zip.generateAsync({ type: 'uint8array' });
}
