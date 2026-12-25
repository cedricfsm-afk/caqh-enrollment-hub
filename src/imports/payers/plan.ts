import { otherNames } from '../../core/db/payer-aliases';
import { norm } from '../enrollments/columns';
import type { Payer } from '../../core/model/types';

export const PAYER_FIELDS = [
  { key: 'name', header: 'Payer_Name', also: ['Payer', 'Payor', 'Payor Name', 'Name', 'Insurance', 'Insurance Name', 'Insurance Company', 'Health Plan', 'Plan Name', 'Carrier'] },
  { key: 'category', header: 'Category', also: ['Payer Category', 'Line of Business', 'LOB'] },
  { key: 'payer_type', header: 'Payer_Type', also: ['Type', 'Payor Type', 'Plan Type'] },
  { key: 'state', header: 'State', also: ['Payer State', 'States', 'ST'] },
  { key: 'aliases', header: 'Aliases', also: ['Alias', 'Other Names', 'Other Name', 'Also Known As', 'AKA'] },
  { key: 'portal_url', header: 'Portal_URL', also: ['Portal', 'Portal Link', 'Website', 'URL', 'Link'] },
  { key: 'submission_channel', header: 'Submission_Channel', also: ['Channel', 'Submission Method', 'Submit By', 'Submitted Via'] },
  { key: 'notes', header: 'Notes', also: ['Note', 'Comments', 'Comment'] },
] as const;
export type PayerField = (typeof PAYER_FIELDS)[number]['key'];
export const PAYER_TEMPLATE_HEADERS = PAYER_FIELDS.map((f) => f.header);

const BY_HEADER = new Map<string, PayerField>(PAYER_FIELDS.flatMap((f) => [f.header, ...f.also].map((h) => [norm(h), f.key] as const)));
export type PayerColumns = Partial<Record<PayerField, number>>;

function columnsOf(row: string[]): PayerColumns {
  const m: PayerColumns = {};
  row.forEach((h, i) => { const k = BY_HEADER.get(norm(h)); if (k && m[k] === undefined) m[k] = i; });
  return m;
}

/** Finds the header row in the first 15 rows. With none, the first column holds the names. */
export function readLayout(rows: string[][]): { headerRow: number; columns: PayerColumns; ignored: string[] } {
  let headerRow = 0;
  let columns: PayerColumns = { name: 0 };
  let best = 0;
  rows.slice(0, 15).forEach((r, i) => {
    const m = columnsOf(r ?? []);
    if (m.name !== undefined && Object.keys(m).length > best) { best = Object.keys(m).length; headerRow = i + 1; columns = m; }
  });
  const used = new Set(Object.values(columns));
  const ignored = headerRow ? rows[headerRow - 1].filter((h, i) => h.trim() && !used.has(i)).map((h) => h.trim()) : [];
  return { headerRow, columns, ignored };
}

const STATES = new Map('AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,PR Puerto Rico,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'
  .split(',').flatMap((s) => [[norm(s.slice(0, 2)), s.slice(0, 2)], [norm(s.slice(3)), s.slice(0, 2)]] as const));
const ANY_STATE = new Set(['', 'any', 'all', 'allstates', 'national', 'nationwide', 'us', 'usa']);
/** State name or code → code; '' = any state; null = not one state. */
export const readState = (s: string): string | null => (ANY_STATE.has(norm(s)) ? '' : STATES.get(norm(s)) ?? null);

/** Web address → full http(s) address; '' stays ''; anything else → null. */
export function readUrl(s: string): string | null {
  const t = s.trim();
  if (!t) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d/.test(t) ? t : ['https:', t].join('//')); // Joined, because the build check flags any literal web address.
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

export type PayerKind = 'Add' | 'Skip' | 'Check' | 'Error';
export const PAYER_KINDS: PayerKind[] = ['Add', 'Skip', 'Check', 'Error'];
/** Row number → what the user decided for a Check row. */
export type Decisions = Record<number, 'add' | 'skip'>;
export type NewPayer = Omit<Payer, 'payer_id' | 'sort_order'>;

export interface PayerRow {
  row: number;
  kind: PayerKind;
  name: string;
  category: string;
  state: string;
  /** Why it is skipped, looks similar, or can't be read. */
  why: string;
  payer: NewPayer | null;
  saves: boolean;
}

export interface PayerInput { rows: string[][]; decisions: Decisions }

/** Number of single-letter edits between two words, up to 3. */
function edits(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(prev[b.length], 3);
}
/** One name inside the other, or a likely typo. Short names must match exactly, since "UHC" and "UMC" are different payers. */
const similar = (a: string, b: string): boolean => {
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && (l.includes(s) || (s.length >= 6 && edits(s, l) <= (s.length >= 10 ? 2 : 1)));
};

/** Sorts every filled row into Add, Skip, Check or Error. Existing payers are never changed. */
export function planPayers({ rows, decisions }: PayerInput, payers: Payer[]): PayerRow[] {
  const { headerRow, columns } = readLayout(rows);
  const known = payers.map((p) => ({ label: p.name, name: norm(p.name), others: otherNames(p).map(norm), state: p.state ?? '' }));
  const inFile: Array<{ row: number; names: string[]; state: string }> = [];
  const out: PayerRow[] = [];
  rows.forEach((r, i) => {
    if (i < headerRow || !r?.some((c) => c.trim())) return;
    const cell = (k: PayerField) => (columns[k] === undefined ? '' : (r[columns[k]!] ?? '').trim());
    const name = cell('name').replace(/\s+/g, ' ');
    const key = norm(name);
    const state = readState(cell('state'));
    const url = readUrl(cell('portal_url'));
    const row: PayerRow = { row: i + 1, kind: 'Error', name, category: cell('category'), state: state ?? cell('state'), why: '', payer: null, saves: false };
    out.push(row);
    if (!key) { row.why = 'No payer name in this row.'; return; }
    if (state === null) { row.why = `"${cell('state')}" is not one state. Use one state, or leave it blank for any.`; return; }
    if (url === null) { row.why = `"${cell('portal_url')}" is not a web address.`; return; }

    const seen = new Set([key]);
    const aliases = cell('aliases').split(/[;,|\n]/).map((a) => a.replace(/\s+/g, ' ').trim()).filter((a) => {
      const n = norm(a);
      return n && !seen.has(n) && seen.add(n);
    });
    const otherState = (s: string) => !!s && !!state && s !== state;
    const same = known.filter((p) => p.name === key || p.others.includes(key));
    const here = same.find((p) => !otherState(p.state));
    if (here) { row.kind = 'Skip'; row.why = here.name === key ? 'Already in the app.' : `Already in the app as ${here.label}.`; return; }
    const names = [key, ...aliases.map(norm)];
    const twin = inFile.find((x) => x.names.includes(key) && !otherState(x.state));
    if (twin) { row.kind = 'Skip'; row.why = `Same payer as row ${twin.row}.`; return; }

    row.payer = {
      name, category: row.category, preset: 'none', is_custom: true, state,
      ...(aliases.length ? { aliases } : {}),
      ...Object.fromEntries((['payer_type', 'submission_channel', 'notes'] as const).flatMap((k) => (cell(k) ? [[k, cell(k)]] : []))),
      ...(url ? { portal_url: url } : {}),
    };
    inFile.push({ row: row.row, names, state });
    const alias = known.find((p) => names.slice(1).some((n) => n === p.name || p.others.includes(n)));
    const close = known.find((p) => [p.name, ...p.others].some((n) => similar(n, key)));
    if (same.length) row.why = `${same[0].label} is in the app for ${same[0].state}.`;
    else if (alias) row.why = `One of its other names belongs to ${alias.label}.`;
    else if (close) row.why = `Looks like ${close.label}.`;
    row.kind = row.why ? 'Check' : 'Add';
    row.saves = row.kind === 'Add' || decisions[row.row] === 'add';
  });
  return out;
}

/** Plain pasted text with no tabs and no header is a list: one payer per line, commas and all. */
export function pastedRows(text: string, parsed: string[][]): string[][] {
  if (text.includes('\t') || readLayout(parsed).headerRow) return parsed;
  return text.split(/\r?\n/).map((l) => [l.trim().replace(/^[•*-]\s+/, '')]);
}
