import JSZip from 'jszip';

/**
 * Minimal .xlsx reader/patcher on top of JSZip (no extra library).
 * Filling edits only the cells it writes, so the payer's sheets, header rows, styles,
 * merged cells, dropdowns, conditional formats, hidden sheets and formulas stay as they were.
 */

export interface SheetInfo {
  name: string;
  /** Zip path, e.g. xl/worksheets/sheet2.xml */
  path: string;
  hidden: boolean;
  /** First rows as text, [rowIndex][colIndex]; formula cells read as ''. */
  head: string[][];
}

export type XlsxInspection = { ok: true; sheets: SheetInfo[] } | { ok: false; reason: 'not_xlsx' | 'encrypted' };

export const HEAD_ROWS = 30;

/** 0 → A, 27 → AB */
export function colLetter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** A → 0, AB → 27 */
export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
const splitRef = (ref: string): { col: number; row: number } | null => {
  const m = ref.match(/^\$?([A-Z]+)\$?(\d+)$/i);
  return m ? { col: colIndex(m[1]), row: Number(m[2]) } : null;
};

const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    return String.fromCodePoint(k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  }).replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    // XML 1.0 forbids most control characters.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

const attr = (attrs: string, name: string): string | undefined => {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return m ? decode(m[1]) : undefined;
};

/** Text of every <t> in a fragment, skipping phonetic runs. */
const textOf = (xml: string, p: string): string =>
  [...xml.replace(new RegExp(`<${p}rPh\\b[\\s\\S]*?</${p}rPh>`, 'g'), '')
    .matchAll(new RegExp(`<${p}t(?:\\s[^>]*)?>([\\s\\S]*?)</${p}t>`, 'g'))].map((m) => decode(m[1])).join('');

/** Namespace prefix ('' or 'x:') a part uses for its main elements. */
const prefixOf = (xml: string, local: string): string => xml.match(new RegExp(`<(\\w+:)?${local}\\b`))?.[1] ?? '';

const rowRe = (p: string) => new RegExp(`<${p}row\\b([^>]*?)/>|<${p}row\\b([^>]*)>([\\s\\S]*?)</${p}row>`, 'g');
const cellRe = (p: string) => new RegExp(`<${p}c\\b([^>]*?)/>|<${p}c\\b([^>]*)>([\\s\\S]*?)</${p}c>`, 'g');

async function loadZip(bytes: Uint8Array): Promise<JSZip | null> {
  try {
    return await JSZip.loadAsync(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

const resolvePath = (base: string, target: string): string => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
};

const relsPath = (part: string) => {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
};

async function readRels(zip: JSZip, part: string): Promise<Map<string, { target: string; type: string }>> {
  const xml = await zip.file(relsPath(part))?.async('string');
  const out = new Map<string, { target: string; type: string }>();
  if (!xml) return out;
  for (const m of xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], 'Id');
    const target = attr(m[1], 'Target');
    if (id && target && attr(m[1], 'TargetMode') !== 'External') out.set(id, { target: resolvePath(part, target), type: attr(m[1], 'Type') ?? '' });
  }
  return out;
}

async function workbookPart(zip: JSZip): Promise<string> {
  const root = await zip.file('_rels/.rels')?.async('string');
  const m = root?.match(/<(?:\w+:)?Relationship\b[^>]*Type="[^"]*\/officeDocument"[^>]*>/);
  const target = m ? attr(m[0], 'Target') : undefined;
  return target ? target.replace(/^\//, '') : 'xl/workbook.xml';
}

async function sharedStrings(zip: JSZip, wbPart: string): Promise<string[]> {
  const rels = await readRels(zip, wbPart);
  const sst = [...rels.values()].find((r) => r.type.endsWith('/sharedStrings'))?.target;
  const xml = sst ? await zip.file(sst)?.async('string') : undefined;
  if (!xml) return [];
  const p = prefixOf(xml, 'sst');
  return [...xml.matchAll(new RegExp(`<${p}si\\b[^>]*?(?:/>|>([\\s\\S]*?)</${p}si>)`, 'g'))].map((m) => textOf(m[1] ?? '', p));
}

function cellText(attrs: string, body: string, p: string, sst: string[], results = false): string {
  if (!results && new RegExp(`<${p}f\\b`).test(body)) return '';
  const t = attr(attrs, 't');
  if (t === 'inlineStr') return textOf(body, p);
  const v = body.match(new RegExp(`<${p}v>([\\s\\S]*?)</${p}v>`))?.[1];
  if (v === undefined) return '';
  if (t === 's') return sst[Number(v)] ?? '';
  if (t === 'b') return v === '1' ? 'TRUE' : 'FALSE';
  if (t === 'e') return results ? '' : decode(v);
  // Long whole numbers can be stored as 1.234567893E9.
  if (results && t !== 'str' && /e/i.test(v) && Number.isSafeInteger(Number(v))) return String(Number(v));
  return decode(v);
}

/** First rows as text. `results` also reads the saved result of formula cells. */
function readHead(xml: string, sst: string[], maxRows = HEAD_ROWS, results = false): string[][] {
  const p = prefixOf(xml, 'worksheet');
  const data = xml.match(new RegExp(`<${p}sheetData\\b[^>]*>([\\s\\S]*?)</${p}sheetData>`))?.[1] ?? '';
  const out: string[][] = [];
  let rowNo = 0;
  for (const m of data.matchAll(rowRe(p))) {
    const attrs = m[1] ?? m[2];
    rowNo = Number(attr(attrs, 'r') ?? rowNo + 1);
    if (rowNo > maxRows) break;
    const cells: string[] = [];
    let col = -1;
    for (const c of (m[3] ?? '').matchAll(cellRe(p))) {
      const ca = c[1] ?? c[2];
      const ref = attr(ca, 'r');
      col = ref ? (splitRef(ref)?.col ?? col + 1) : col + 1;
      const text = cellText(ca, c[3] ?? '', p, sst, results);
      if (text !== '') cells[col] = text;
    }
    out[rowNo - 1] = Array.from(cells, (v) => v ?? '');
  }
  return Array.from(out, (r) => r ?? []);
}

interface OpenBook { wb: string; sst: string[]; sheets: Array<{ name: string; path: string; hidden: boolean; xml: string }> }

async function openBook(bytes: Uint8Array): Promise<({ ok: true } & OpenBook) | { ok: false; reason: 'not_xlsx' | 'encrypted' }> {
  const zip = await loadZip(bytes);
  if (!zip) {
    // Password-protected workbooks are an OLE container, not a zip.
    const b = new Uint8Array(bytes);
    const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
    return { ok: false, reason: ole ? 'encrypted' : 'not_xlsx' };
  }
  const wbPart = await workbookPart(zip);
  const wb = await zip.file(wbPart)?.async('string');
  if (!wb) return { ok: false, reason: 'not_xlsx' };
  const rels = await readRels(zip, wbPart);
  const sst = await sharedStrings(zip, wbPart);
  const sheets: OpenBook['sheets'] = [];
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const name = attr(m[1], 'name') ?? '';
    const rid = m[1].match(/\br:id="([^"]+)"|\b\w+:id="([^"]+)"/);
    const rel = rels.get(rid?.[1] ?? rid?.[2] ?? '');
    if (!rel?.type.endsWith('/worksheet')) continue; // chart sheets etc.
    const xml = await zip.file(rel.target)?.async('string');
    if (xml === undefined) continue;
    const state = attr(m[1], 'state');
    sheets.push({ name, path: rel.target, hidden: state === 'hidden' || state === 'veryHidden', xml });
  }
  return sheets.length ? { ok: true, wb, sst, sheets } : { ok: false, reason: 'not_xlsx' };
}

/** Lists the workbook's sheets with their first rows. */
export async function inspectXlsx(bytes: Uint8Array): Promise<XlsxInspection> {
  const b = await openBook(bytes);
  if (!b.ok) return b;
  return { ok: true, sheets: b.sheets.map(({ xml, ...s }) => ({ ...s, head: readHead(xml, b.sst) })) };
}

/** Every row of the visible sheets as text, with formula results. Dates come back as Excel day numbers. */
export async function readXlsxRows(bytes: Uint8Array): Promise<
  { ok: true; date1904: boolean; sheets: Array<{ name: string; rows: string[][] }> } | { ok: false; reason: 'not_xlsx' | 'encrypted' }> {
  const b = await openBook(bytes);
  if (!b.ok) return b;
  return {
    ok: true,
    date1904: /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(1|true)"/.test(b.wb),
    sheets: b.sheets.filter((s) => !s.hidden).map((s) => ({ name: s.name, rows: readHead(s.xml, b.sst, Infinity, true) })),
  };
}

/** Row number (1-based) → column index (0-based) → text to write. Blank text leaves the cell alone. */
export type CellWrites = Map<number, Map<number, string>>;

export interface XlsxFillResult {
  bytes: Uint8Array;
  /** Cells skipped because the template has a formula there. */
  formulaCells: string[];
}

function colStyles(xml: string, p: string): Map<number, string> {
  const out = new Map<number, string>();
  const cols = xml.match(new RegExp(`<${p}cols\\b[^>]*>([\\s\\S]*?)</${p}cols>`))?.[1] ?? '';
  for (const m of cols.matchAll(new RegExp(`<${p}col\\b([^>]*)/?>`, 'g'))) {
    const s = attr(m[1], 'style');
    const min = Number(attr(m[1], 'min'));
    const max = Number(attr(m[1], 'max'));
    if (!s || !min || !max) continue;
    for (let c = min; c <= Math.min(max, 16384); c++) out.set(c - 1, s);
  }
  return out;
}

const inlineCell = (p: string, ref: string, style: string | undefined, text: string): string =>
  `<${p}c r="${ref}"${style ? ` s="${style}"` : ''} t="inlineStr"><${p}is><${p}t xml:space="preserve">${esc(text)}</${p}t></${p}is></${p}c>`;

function patchRow(p: string, rowNo: number, rowAttrs: string, body: string, writes: Map<number, string>,
  styles: Map<number, string>, formulaCells: string[]): string {
  const rowStyle = attr(rowAttrs, 'customFormat') === '1' ? attr(rowAttrs, 's') : undefined;
  const cells: Array<{ col: number; xml: string }> = [];
  let col = -1;
  for (const c of body.matchAll(cellRe(p))) {
    const ca = c[1] ?? c[2];
    const ref = attr(ca, 'r');
    col = ref ? (splitRef(ref)?.col ?? col + 1) : col + 1;
    cells.push({ col, xml: c[0] });
  }
  const tail = body.replace(cellRe(p), ''); // e.g. <extLst> inside a row (rare): keep it
  for (const [ci, text] of writes) {
    if (!text) continue;
    const ref = `${colLetter(ci)}${rowNo}`;
    const at = cells.findIndex((c) => c.col === ci);
    if (at >= 0) {
      const old = cells[at].xml;
      if (new RegExp(`<${p}f\\b`).test(old)) { formulaCells.push(ref); continue; }
      const oa = old.match(new RegExp(`^<${p}c\\b([^>]*?)/?>`))?.[1] ?? '';
      cells[at] = { col: ci, xml: inlineCell(p, ref, attr(oa, 's'), text) };
    } else {
      cells.push({ col: ci, xml: inlineCell(p, ref, styles.get(ci) ?? rowStyle, text) });
    }
  }
  cells.sort((a, b) => a.col - b.col);
  // `spans` is only an optimization hint; drop it on rows we change so it can't be wrong.
  const attrs = rowAttrs.replace(/\s+spans="[^"]*"/, '');
  return `<${p}row${attrs}>${cells.map((c) => c.xml).join('')}${tail}</${p}row>`;
}

function patchSheet(xml: string, writes: CellWrites): { xml: string; formulaCells: string[]; maxRow: number; maxCol: number } {
  const p = prefixOf(xml, 'worksheet');
  const formulaCells: string[] = [];
  const styles = colStyles(xml, p);
  // Normalize an empty <sheetData/> so there is a body to insert rows into.
  xml = xml.replace(new RegExp(`<${p}sheetData\\b([^>]*?)/>`), `<${p}sheetData$1></${p}sheetData>`);
  const open = xml.match(new RegExp(`<${p}sheetData\\b[^>]*>`));
  if (!open) throw new Error('This sheet has no data area.');
  const start = open.index! + open[0].length;
  const end = xml.indexOf(`</${p}sheetData>`, start);
  const data = xml.slice(start, end);
  const pending = new Map(writes);
  const parts: Array<{ row: number; xml: string }> = [];
  let rowNo = 0;
  for (const m of data.matchAll(rowRe(p))) {
    const attrs = m[1] ?? m[2];
    rowNo = Number(attr(attrs, 'r') ?? rowNo + 1);
    const w = pending.get(rowNo);
    if (w) {
      pending.delete(rowNo);
      const a = /\br="/.test(attrs) ? attrs : ` r="${rowNo}"${attrs}`;
      parts.push({ row: rowNo, xml: patchRow(p, rowNo, a, m[3] ?? '', w, styles, formulaCells) });
    } else {
      parts.push({ row: rowNo, xml: m[0] });
    }
  }
  for (const [r, w] of pending) parts.push({ row: r, xml: patchRow(p, r, ` r="${r}"`, '', w, styles, formulaCells) });
  parts.sort((a, b) => a.row - b.row);
  let maxRow = 0;
  let maxCol = 0;
  for (const [r, w] of writes) {
    if (![...w.values()].some(Boolean)) continue;
    maxRow = Math.max(maxRow, r);
    for (const [c, t] of w) if (t && !formulaCells.includes(`${colLetter(c)}${r}`)) maxCol = Math.max(maxCol, c);
  }
  let out = xml.slice(0, start) + parts.map((x) => x.xml).join('') + xml.slice(end);
  out = out.replace(new RegExp(`<${p}dimension\\b([^>]*?)ref="([^"]*)"`), (all, pre: string, ref: string) => {
    const [a, b = a] = ref.split(':');
    const s = splitRef(a);
    const e = splitRef(b);
    if (!s || !e || !maxRow) return all;
    const r2 = Math.max(e.row, maxRow);
    const c2 = Math.max(e.col, maxCol);
    return `<${p}dimension${pre}ref="${colLetter(Math.min(s.col, 0))}${Math.min(s.row, 1)}:${colLetter(c2)}${r2}"`;
  });
  return { xml: out, formulaCells, maxRow, maxCol };
}

/** Grows an Excel table that starts at the header row so new rows stay inside it. */
async function growTables(zip: JSZip, sheetPath: string, headerRow: number, maxRow: number) {
  const rels = await readRels(zip, sheetPath);
  for (const r of rels.values()) {
    if (!r.type.endsWith('/table')) continue;
    const xml = await zip.file(r.target)?.async('string');
    if (!xml) continue;
    const m = xml.match(/<(?:\w+:)?table\b[^>]*\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/);
    if (!m || Number(m[2]) !== headerRow || Number(m[4]) >= maxRow) continue;
    const next = `${m[1]}${m[2]}:${m[3]}${maxRow}`;
    const old = `${m[1]}${m[2]}:${m[3]}${m[4]}`;
    zip.file(r.target, xml.split(`ref="${old}"`).join(`ref="${next}"`));
  }
}

/** Writes text cells into one sheet and returns the new workbook bytes. */
export async function fillXlsx(bytes: Uint8Array, sheetPath: string, writes: CellWrites, headerRow = 0): Promise<XlsxFillResult> {
  const zip = await loadZip(bytes);
  if (!zip) throw new Error('This file could not be read as an Excel workbook.');
  const xml = await zip.file(sheetPath)?.async('string');
  if (xml === undefined) throw new Error('The saved sheet is missing from this workbook.');
  const r = patchSheet(xml, writes);
  zip.file(sheetPath, r.xml);
  if (headerRow && r.maxRow) await growTables(zip, sheetPath, headerRow, r.maxRow);
  // Ask Excel to recalculate on open so counters/lookups in the template see the new rows.
  const wbPart = await workbookPart(zip);
  const wb = await zip.file(wbPart)?.async('string');
  if (wb) {
    const next = wb.replace(/<((?:\w+:)?calcPr)\b([^>]*?)(\/?)>/, (all, tag: string, a: string, close: string) =>
      /fullCalcOnLoad=/.test(a) ? all : `<${tag}${a} fullCalcOnLoad="1"${close}>`);
    if (next !== wb) zip.file(wbPart, next);
  }
  const out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  return { bytes: out, formulaCells: r.formulaCells };
}
