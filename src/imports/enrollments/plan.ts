import { locationName, providerName } from '../../core/model/names';
import { otherNames } from '../../core/db/payer-aliases';
import { toCsv } from '../../files/format';
import { fmtDate } from '../../core/model/dates';
import { blankEnrollment } from '../../core/model/factories';
import type { Assignment, Enrollment, Location, Payer, Provider } from '../../core/model/types';
import {
  DATE_FIELDS, IMPORT_FIELDS, TEXT_FIELDS, labelFor, norm, readWord, wordKey,
  type ColumnMap, type EnrollmentField, type EnrollmentPatch, type FieldKey, type WordField, type WordMap,
} from './columns';
import { readDate } from './read';

export interface HubData {
  providers: Provider[];
  locations: Location[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
}

export type RowKind = 'New' | 'Update' | 'Unchanged' | 'Needs a match' | 'Error';
export const ROW_KINDS: RowKind[] = ['New', 'Update', 'Unchanged', 'Needs a match', 'Error'];
export type ExistingMode = 'skip' | 'update';

/** Something in the row that fits several records, or none for sure. The user's pick applies to every row with the same text. */
export interface Choice {
  what: 'provider' | 'location' | 'payer';
  key: string;
  /** What the file says. */
  text: string;
  options: Array<{ id: string; label: string; likely: boolean }>;
  picked: string;
}
export type Picks = Record<string, string>;

export interface PlanRow {
  /** Row number in the file. */
  row: number;
  cells: Partial<Record<FieldKey, string>>;
  kind: RowKind;
  provider: string;
  location: string;
  payer: string;
  status: string;
  problems: string[];
  choices: Choice[];
  changes: Array<{ field: EnrollmentField; before: string; after: string }>;
  /** Saving also puts the provider at this location. */
  assigns: boolean;
  /** The enrollment to write (New and Update only). */
  enrollment: Enrollment | null;
}

export interface PlanInput {
  rows: string[][];
  /** 1-based; 0 = no header row. */
  headerRow: number;
  columns: ColumnMap;
  words: WordMap;
  picks: Picks;
  date1904: boolean;
}

const CREDENTIAL = /[\s,]+(md|do|np|pa|pa-c|fnp|fnp-c|fnp-bc|aprn|rn|dnp|phd|psyd|lcsw|lpc|lmft|dds|dmd|dc|dpm|od|pt|ot|slp|bcba)\.?$/i;
const bareName = (s: string): string => {
  let t = s.trim();
  while (CREDENTIAL.test(t)) t = t.replace(CREDENTIAL, '');
  return t;
};
const firstWord = (s: string) => norm(s.trim().split(/\s+/)[0] ?? '');

interface NameInFile { last: string; first: string; full: string }
function nameOf(c: PlanRow['cells']): NameInFile {
  const last = bareName(c.last_name ?? '');
  const first = bareName(c.first_name ?? '');
  if (last || first) return { last, first, full: '' };
  const full = bareName(c.full_name ?? '');
  const comma = full.indexOf(',');
  return comma > 0 ? { last: full.slice(0, comma).trim(), first: full.slice(comma + 1).trim(), full: '' } : { last: '', first: '', full };
}
const nameText = (n: NameInFile) => n.full || [n.last, n.first].filter(Boolean).join(', ');

function nameMatches(p: Provider, n: NameInFile): boolean {
  const pl = norm(p.legal_last_name);
  const pf = firstWord(p.legal_first_name);
  if (!pl) return false;
  if (n.full) {
    const f = norm(n.full);
    return !!pf && ((f.startsWith(pf) && f.endsWith(pl) && f.length >= pf.length + pl.length) || f === pl + norm(p.legal_first_name));
  }
  return norm(n.last) === pl && (!n.first || firstWord(n.first) === pf);
}
/** Loose check for a row whose NPI already matched: is the last name plausibly the same person? */
function nameFits(p: Provider, n: NameInFile): boolean {
  const pl = norm(p.legal_last_name);
  const text = norm(n.full || n.last);
  return !pl || !text || text.includes(pl) || (!n.full && pl.includes(text));
}

type Match<T> = { hit: T } | { choose: T[]; others: T[] } | { problem: string };

function matchProvider(c: PlanRow['cells'], data: HubData): Match<Provider> {
  const npi = (c.individual_npi ?? '').replace(/[\s-]/g, '');
  const name = nameOf(c);
  const text = nameText(name);
  if (!npi && !text) return { problem: 'No provider NPI or name in this row.' };
  if (npi && !/^\d{10}$/.test(npi)) return { problem: `"${c.individual_npi}" is not a 10-digit NPI.` };
  const byName = text ? data.providers.filter((p) => nameMatches(p, name)) : [];
  if (npi) {
    const byNpi = data.providers.filter((p) => p.individual_npi === npi);
    if (byNpi.length === 1 && nameFits(byNpi[0], name)) return { hit: byNpi[0] };
    if (byNpi.length) return { choose: [...new Set([...byNpi, ...byName])], others: [] };
    if (!byName.length) return { problem: 'No provider with this NPI. Add the provider first.' };
    // Same name but a different saved NPI may be someone else: ask.
    return byName.length === 1 && !byName[0].individual_npi ? { hit: byName[0] } : { choose: byName, others: [] };
  }
  if (!byName.length) return { problem: `No provider named ${text}. Add the provider first.` };
  // A last name alone is not enough to be sure.
  return byName.length === 1 && (name.full || name.first) ? { hit: byName[0] } : { choose: byName, others: [] };
}

function matchLocation(c: PlanRow['cells'], provider: Provider | null, data: HubData): Match<Location> {
  if (!data.locations.length) return { problem: 'No locations yet. Add a Facility/Group first.' };
  const npi = (c.group_npi ?? '').replace(/[\s-]/g, '');
  const name = norm(c.location_name ?? '');
  const byNpi = npi ? data.locations.filter((l) => l.group_npi.replace(/\D/g, '') === npi) : [];
  const named = (ls: Location[]) => {
    const own = ls.filter((l) => norm(l.service_location_name) === name);
    return own.length ? own : ls.filter((l) => [l.group_name, l.dba_name].some((x) => x && norm(x) === name));
  };
  const byName = name ? named(data.locations) : [];
  let likely: Location[];
  if (npi && name) {
    const both = named(byNpi);
    if (both.length === 1) return { hit: both[0] };
    likely = both.length ? both : [...new Set([...byNpi, ...byName])];
  } else {
    likely = npi ? byNpi : byName;
    if (likely.length === 1) return { hit: likely[0] };
  }
  if (!likely.length && provider) {
    const at = new Set(data.assignments.filter((a) => a.provider_id === provider.provider_id).map((a) => a.location_id));
    likely = data.locations.filter((l) => at.has(l.location_id));
  }
  return { choose: likely, others: data.locations.filter((l) => !likely.includes(l)) };
}

function matchPayer(text: string, data: HubData): Match<Payer> {
  const t = norm(text);
  if (!t) return { problem: 'No payer in this row.' };
  const exact = data.payers.filter((p) => norm(p.name) === t);
  const hits = exact.length ? exact : data.payers.filter((p) => otherNames(p).some((a) => norm(a) === t));
  if (hits.length === 1) return { hit: hits[0] };
  const likely = hits.length ? hits : data.payers.filter((p) => norm(p.name).includes(t) || t.includes(norm(p.name)));
  return { choose: likely, others: data.payers.filter((p) => !likely.includes(p)) };
}

const show = (f: EnrollmentField, v: string) => ((DATE_FIELDS as readonly string[]).includes(f) ? fmtDate(v) : v);
const cellsOf = (r: string[], m: ColumnMap): PlanRow['cells'] =>
  Object.fromEntries(IMPORT_FIELDS.flatMap((f) => (m[f.key] === undefined ? [] : [[f.key, (r[m[f.key]!] ?? '').replace(/\s+/g, ' ').trim()]])));

/** Statuses and actions in the file that the app does not know, with how many rows use each. */
export function unknownWords(input: Pick<PlanInput, 'rows' | 'headerRow' | 'columns'>): Array<{ field: WordField; key: string; text: string; count: number }> {
  const out = new Map<string, { field: WordField; key: string; text: string; count: number }>();
  for (const r of input.rows.slice(input.headerRow)) {
    const c = cellsOf(r ?? [], input.columns);
    for (const field of ['status', 'enrollment_action'] as const) {
      const text = c[field] ?? '';
      if (readWord(field, text, {}) !== undefined) continue;
      const key = wordKey(field, text);
      const seen = out.get(key);
      if (seen) seen.count++; else out.set(key, { field, key, text, count: 1 });
    }
  }
  return [...out.values()];
}

/** Sorts every filled row of the file into one of the five kinds. Reads only; nothing is saved. */
export function planRows(input: PlanInput, data: HubData): PlanRow[] {
  const enrolled = new Map(data.enrollments.map((e) => [`${e.provider_id}|${e.location_id}|${e.payer_id}`, e]));
  const assigned = new Set(data.assignments.map((a) => `${a.provider_id}|${a.location_id}`));
  const seen = new Map<string, number>();
  const out: PlanRow[] = [];
  input.rows.forEach((raw, i) => {
    if (i < input.headerRow || !raw?.some((c) => c.trim())) return;
    const cells = cellsOf(raw, input.columns);
    const problems: string[] = [];
    const choices: Choice[] = [];

    /** The matched record, the user's pick, or null (with the problem or open choice noted). */
    const settle = <T,>(what: Choice['what'], text: string, scope: string, m: Match<T>, id: (x: T) => string, label: (x: T) => string): T | null => {
      if ('hit' in m) return m.hit;
      if ('problem' in m) { problems.push(m.problem); return null; }
      const key = `${what}:${scope}`;
      const all = [...m.choose, ...m.others];
      const pick = all.find((x) => id(x) === input.picks[key]) ?? null;
      choices.push({ what, key, text, picked: pick ? id(pick) : '', options: all.map((x) => ({ id: id(x), label: label(x), likely: m.choose.includes(x) })) });
      return pick;
    };
    const npiAt = (l: Location) => (l.group_npi ? ` (NPI ${l.group_npi})` : '');
    const who = nameText(nameOf(cells));
    const provider = settle('provider', who || cells.individual_npi || '', `${cells.individual_npi ?? ''}|${norm(who)}`, matchProvider(cells, data),
      (p) => p.provider_id, (p) => `${providerName(p)}${p.individual_npi ? ` (NPI ${p.individual_npi})` : ''}`);
    const where = cells.location_name || cells.group_npi || '';
    // A row with no location at all is only answered for its own provider, never for the whole file.
    const location = settle('location', where, where ? `${norm(cells.location_name ?? '')}|${cells.group_npi ?? ''}` : `none|${cells.individual_npi ?? ''}|${norm(who)}`,
      matchLocation(cells, provider, data), (l) => l.location_id, (l) => `${locationName(l)}${npiAt(l)}`);
    const payer = settle('payer', cells.payer_name ?? '', norm(cells.payer_name ?? ''), matchPayer(cells.payer_name ?? '', data), (p) => p.payer_id, (p) => (p.is_custom && p.state ? `${p.name} (${p.state})` : p.name));

    const patch: EnrollmentPatch = {};
    const set = (f: EnrollmentField, v: string) => { (patch as Record<string, string>)[f] = v; };
    for (const f of ['status', 'enrollment_action'] as const) {
      const w = readWord(f, cells[f] ?? '', input.words);
      if (w === undefined) problems.push(`${labelFor(f)} "${cells[f]}" is not one the app uses. Match it in the Columns step.`);
      else if (w) set(f, w);
    }
    for (const f of DATE_FIELDS) {
      const d = readDate(cells[f] ?? '', input.date1904);
      if (d === null) problems.push(`${labelFor(f)} "${cells[f]}" is not a date.`);
      else if (d) { set(f, d); cells[f] = fmtDate(d); }
    }
    for (const f of TEXT_FIELDS) if (cells[f]) set(f, cells[f]!);

    const row: PlanRow = {
      row: i + 1, cells, kind: 'Error', problems, choices, changes: [], assigns: false, enrollment: null,
      provider: provider ? providerName(provider) : who || cells.individual_npi || '',
      location: location ? locationName(location) : where,
      payer: payer ? payer.name : cells.payer_name ?? '',
      status: patch.status ?? cells.status ?? '',
    };
    out.push(row);
    if (problems.length) return;
    if (!provider || !location || !payer) { row.kind = 'Needs a match'; return; }

    const key = `${provider.provider_id}|${location.location_id}|${payer.payer_id}`;
    const first = seen.get(key);
    if (first) { problems.push(`Same provider, location and payer as row ${first}.`); return; }
    seen.set(key, row.row);
    const now = enrolled.get(key);
    const next: Enrollment = { ...(now ?? blankEnrollment(provider.provider_id, location.location_id, payer.payer_id)), ...patch };
    row.status = next.status;
    row.assigns = !assigned.has(`${provider.provider_id}|${location.location_id}`);
    if (!now) { row.kind = 'New'; row.enrollment = next; return; }
    row.changes = (Object.keys(patch) as EnrollmentField[]).filter((f) => (now[f] ?? '') !== next[f])
      .map((field) => ({ field, before: show(field, now[field] ?? ''), after: show(field, next[field] ?? '') }));
    row.kind = row.changes.length ? 'Update' : 'Unchanged';
    if (row.changes.length) row.enrollment = next;
  });
  return out;
}

export const willSave = (r: PlanRow, mode: ExistingMode): boolean => r.kind === 'New' || (r.kind === 'Update' && mode === 'update');
export const isProblem = (r: PlanRow): boolean => r.kind === 'Error' || r.kind === 'Needs a match';

/**
 * Rows that were not imported, in template columns plus the reason, so they can be fixed and imported again.
 * Only columns the user matched go in: other columns of the file (an SSN, say) are never copied.
 */
export function problemCsv(rows: PlanRow[]): string {
  const fields = IMPORT_FIELDS.filter((f) => f.key !== 'full_name' || rows.some((r) => r.cells.full_name));
  return toCsv([...fields.map((f) => f.header), 'Row_In_File', 'Problem'], rows.filter(isProblem).map((r) => [
    ...fields.map((f) => r.cells[f.key] ?? ''), String(r.row),
    [...r.problems, ...r.choices.filter((c) => !c.picked).map((c) => `Pick the ${c.what}.`)].join(' '),
  ]));
}
