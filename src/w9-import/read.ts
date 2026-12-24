import { splitAddress } from '../location-import/plan';
import { loadPdfjs } from '../parser/extract';

export interface W9Values {
  /** Line 1: the name on the tax return. */
  name: string;
  /** Line 2: the business name, if different. */
  dba: string;
  tax_class: string;
  ein: string;
  street: string;
  city: string;
  state: string;
  zip: string;
}
export type W9Read = { ok: true; values: W9Values; notes: string[] } | { ok: false; error: string };

export const TAX_CLASSES = [
  'Individual/sole proprietor', 'C corporation', 'S corporation', 'Partnership', 'Trust/estate',
  'LLC taxed as C corporation', 'LLC taxed as S corporation', 'LLC taxed as partnership',
];

/** The slice of the pdf.js API used here; lets tests pass the Node build. */
interface W9Pdfjs {
  getDocument(src: { data: Uint8Array }): { promise: Promise<{
    numPages: number;
    getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; getAnnotations(): Promise<unknown[]> }>;
  }> };
}
/** A piece of text on the page: printed, typed into a form box, or a tick. */
interface Cell { x: number; y: number; w: number; text: string }
interface Line { y: number; text: string; cells: Array<Cell & { at: number }> }
const TICK = '✔';

type Item = { str?: string; transform?: number[]; width?: number };
type Annotation = { subtype?: string; fieldType?: string; checkBox?: boolean; fieldValue?: unknown; exportValue?: string; rect?: number[]; contentsObj?: { str?: string } };

function cellsOf(items: Item[], annotations: Annotation[]): Cell[] {
  const cells: Cell[] = [];
  for (const { str, transform: t, width } of items) {
    // The words up the left side of the form are turned on their side.
    if (str?.trim() && t && Math.abs(t[1]) < 0.01) cells.push({ x: t[4], y: t[5], w: width ?? 0, text: str.trim() });
  }
  for (const a of annotations) {
    if (!a.rect) continue;
    const [x1, y1, x2, y2] = a.rect;
    const typed = a.fieldType === 'Tx' && typeof a.fieldValue === 'string' ? a.fieldValue
      : a.checkBox && a.fieldValue && a.fieldValue !== 'Off' && a.fieldValue === a.exportValue ? TICK
        // Text put on top of the form, as Preview on a Mac does.
        : a.subtype === 'FreeText' ? a.contentsObj?.str ?? '' : '';
    if (typed.trim()) cells.push({ x: x1 + 2, y: (y1 + y2) / 2 - 3, w: x2 - x1 - 4, text: typed.replace(/\s+/g, ' ').trim() });
  }
  return cells;
}

function linesOf(cells: Cell[]): Line[] {
  const lines: Cell[][] = [];
  for (const c of [...cells].sort((a, b) => b.y - a.y)) {
    const last = lines.at(-1);
    if (last && last[0].y - c.y <= 2) last.push(c); else lines.push([c]);
  }
  return lines.map((l) => {
    let text = '';
    const at = l.sort((a, b) => a.x - b.x).map((c) => {
      if (text) text += ' ';
      const placed = { ...c, at: text.length };
      text += c.text;
      return placed;
    });
    return { y: l[0].y, text, cells: at };
  });
}

/** Where a printed label starts. */
function find(lines: Line[], label: RegExp): { x: number; y: number } | null {
  for (const l of lines) {
    const m = label.exec(l.text);
    const c = m && l.cells.filter((k) => k.at <= m.index).at(-1);
    if (c) return { x: c.x, y: c.y };
  }
  return null;
}

/** Text in reading order. Letters that touch belong to one word. */
function join(cells: Cell[]): string {
  return linesOf(cells).map((l) => {
    let out = '', end = 0, last = '';
    for (const c of l.cells) {
      // Some signing tools leave the same text in the box and on the page.
      if (c.text === last && c.x < end) continue;
      out += (out && c.x - end > 1 ? ' ' : '') + c.text;
      end = c.x + c.w;
      last = c.text;
    }
    return out;
  }).filter((t, i, all) => t !== all[i - 1]).join(' ').replace(/\s+/g, ' ').trim();
}

const CLASS_LABELS: Array<[RegExp, string]> = [
  [/Individual\/sole/i, 'Individual/sole proprietor'], [/\bC corporation\b/i, 'C corporation'], [/\bS corporation\b/i, 'S corporation'],
  [/\bPartnership\b/, 'Partnership'], [/\bTrust\/estate\b/i, 'Trust/estate'],
];
const LLC_AS: Record<string, string> = { C: 'LLC taxed as C corporation', S: 'LLC taxed as S corporation', P: 'LLC taxed as partnership' };

/** Line 3. `right` is where the exemption boxes start. */
function taxClass(cells: Cell[], right: number): string {
  // A tick is a check box, or the mark a printed copy has in its place.
  const ticks = cells.filter((c) => /^[✔✓✗✘☑☒xX48]$/.test(c.text));
  const ticked = (l: Cell) => ticks.some((t) => t !== l && Math.abs(t.y - l.y) < 6 && t.x < l.x && l.x - t.x < 24);
  const llc = cells.find((c) => /^(LLC\. Enter|Limited liability company)/i.test(c.text));
  const other = cells.find((c) => /^Other \(see/i.test(c.text));
  const beside = (l: Cell | undefined, test: (c: Cell) => boolean) =>
    (l ? cells.filter((c) => c !== l && Math.abs(c.y - l.y) < 8 && c.x > l.x + 60 && c.x < right && test(c)) : []);
  const letter = beside(llc, (c) => /^[CSP]$/i.test(c.text))[0]?.text.toUpperCase();
  if (letter) return LLC_AS[letter];
  for (const [label, name] of CLASS_LABELS) if (cells.some((c) => label.test(c.text) && c.text.length < 40 && ticked(c))) return name;
  if (llc && ticked(llc)) return 'LLC';
  return join(beside(other, (c) => /[a-z]/i.test(c.text)));
}

function readPage(cells: Cell[]): W9Read | null {
  const lines = linesOf(cells);
  const name = find(lines, /Name (of entity\/individual|\(as shown on)/i);
  const dba = find(lines, /Business name/);
  const kind = find(lines, /Check (the )?appropriate box/i);
  const street = find(lines, /Address \(number, street/i);
  const city = find(lines, /City, state, and ZIP/i);
  const account = find(lines, /List account number/i);
  const ssnAt = find(lines, /Social security number$/);
  const einAt = find(lines, /Employer identification number$/);
  if (!name || !dba || !kind || !street || !city || !account || !ssnAt || !einAt) return null;

  // Left of the requester's own name and address, which is not this group's.
  const right = (find(lines, /Requester.s name/i)?.x ?? Infinity) - 6;
  const between = (top: { y: number }, bottom: { y: number }, max = Infinity) =>
    cells.filter((c) => c.y < top.y - 2 && c.y > bottom.y + 2 && c.x < max && !/^entity.s name on line 2/.test(c.text));
  const digits = (label: { x: number; y: number }) =>
    join(cells.filter((c) => c.y < label.y - 2 && c.y > label.y - (ssnAt.y - einAt.y) + 2 && c.x > label.x - 10 && /^[\d\s–-]+$/.test(c.text)));

  const notes: string[] = [];
  const einText = digits(einAt), ein = einText.replace(/\D/g, '');
  const likeSsn = /^\d{3}\s?[–-]\s?\d{2}\s?[–-]\s?\d{4}$/.test(einText);
  const hasSsn = likeSsn || /\d/.test(digits(ssnAt));
  const values: W9Values = {
    name: join(between(name, dba)), dba: join(between(dba, kind)), tax_class: taxClass(between(kind, street), right + 60),
    ein: ein.length === 9 && !likeSsn ? ein : '', street: join(between(street, city, right)), city: '', state: '', zip: '',
  };
  const cityLine = join(between(city, account, right));
  if (!values.name && !values.dba && !values.street && !cityLine && !ein && !hasSsn) return { ok: false, error: 'This W-9 is not filled in.' };

  const parts = splitAddress(`-, ${cityLine}`);
  Object.assign(values, parts ? { city: parts.city, state: parts.state, zip: parts.zip } : { city: cityLine });
  if (hasSsn) notes.push('This W-9 has an SSN. It was left out.');
  if (!values.ein && !(hasSsn && !ein)) notes.push('The Tax ID could not be read in full. Type it in.');
  if (!parts && cityLine) notes.push('The city, state and ZIP could not be told apart. Check them.');
  if (!values.tax_class) notes.push('The tax classification could not be read. Pick it if you know it.');
  return { ok: true, values, notes };
}

/** Reads the IRS W-9 (2011 form and later) in a PDF. An SSN on it is noticed, and never given back. */
export async function readW9(pdf: ArrayBuffer, lib?: W9Pdfjs): Promise<W9Read> {
  const pdfjs = lib ?? ((await loadPdfjs()) as unknown as W9Pdfjs);
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(pdf.slice(0)) }).promise;
  } catch (e) {
    return { ok: false, error: (e as Error)?.name === 'PasswordException' ? 'This PDF has a password. Save a copy without it, then try again.' : 'This file could not be read as a PDF.' };
  }
  let any = false;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [{ items }, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
    const cells = cellsOf(items as Item[], annotations as Annotation[]);
    any ||= cells.length > 0;
    const read = readPage(cells);
    if (read) return read;
  }
  return { ok: false, error: any ? 'This is not a W-9 the app can read.' : 'This PDF is a picture (a scan), so there is no text to read. Use the original PDF, or type the details in.' };
}
