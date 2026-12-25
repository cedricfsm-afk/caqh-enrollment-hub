import { db } from '../../core/db/db';
import { logBatch, upsert } from '../../core/db/repo';
import { addDays, parseDate, todayIso } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import { isTerminated, type DocItem, type ExclusionCheck, type ExclusionMatch, type Location, type Provider } from '../../core/model/types';
import { columnOf, readCsvRows } from './csv-stream';

export const OIG = 'OIG LEIE';
export const SAM = 'SAM.gov';
/** A check older than this is due again: OIG updates its list every month. */
export const CHECK_DAYS = 31;

export class ListError extends Error {}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\b(JR|SR|II|III|IV)\b\.?/g, ' ').replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim();
const squash = (s: string) => plain(s).replace(/[ -]/g, '');
const company = (s: string) => plain(s.replace(/[.,]/g, '').replace(/&/g, ' AND ')).replace(/\b(INC|LLC|PLLC|LLP|PC|PA|PLC|LTD|CORP|CORPORATION|INCORPORATED|CO|COMPANY|THE)\b/g, ' ').replace(/[^A-Z0-9]/g, '');
const npiOf = (s: string) => { const d = s.replace(/\D/g, ''); return d.length === 10 && !/^0+$/.test(d) ? d : ''; };
/** 19790412, 04/12/1979 or 1979-04-12 → ISO; zeros and anything else → ''. */
export function listDate(s: string): string {
  const t = s.trim();
  if (/^\d{8}$/.test(t)) return /^0+$/.test(t) ? '' : parseDate(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}`) ?? '';
  return parseDate(t.split(/[ T]/)[0]) ?? '';
}

export interface ListRow { last: string; first: string; business: string; npi: string; dob: string; state: string; type: string; date: string }
interface Layout { list: string; row: (c: string[]) => ListRow | null }

/** Works out which list this is from its header. Understands the OIG and SAM.gov files, and state lists with name columns. */
export function readLayout(h: string[]): Layout {
  const at = {
    last: columnOf(h, 'LASTNAME', 'Last', 'Last Name', 'Provider Last Name'), first: columnOf(h, 'FIRSTNAME', 'First', 'First Name', 'Provider First Name'),
    business: columnOf(h, 'BUSNAME', 'Business Name', 'Name', 'Entity Name', 'Provider Name', 'Organization Name'), npi: columnOf(h, 'NPI', 'NPI Number', 'National Provider Identifier'),
    dob: columnOf(h, 'DOB', 'Date of Birth'), state: columnOf(h, 'STATE', 'State / Province'), type: columnOf(h, 'EXCLTYPE', 'Exclusion Type', 'Sanction Type', 'Reason'),
    date: columnOf(h, 'EXCLDATE', 'Active Date', 'Exclusion Date', 'Effective Date', 'Start Date'), back: columnOf(h, 'REINDATE', 'Reinstatement Date', 'Reinstated Date'),
    end: columnOf(h, 'Termination Date'), cls: columnOf(h, 'Classification'),
  };
  if ((at.last < 0 || at.first < 0) && at.npi < 0) throw new ListError('This file has no name or NPI columns the app knows. Use the CSV from the OIG or SAM.gov download page.');
  const isOig = columnOf(h, 'EXCLTYPE') >= 0 && columnOf(h, 'BUSNAME') >= 0;
  const isSam = at.cls >= 0 && columnOf(h, 'Exclusion Program', 'Excluding Agency') >= 0;
  const today = todayIso();
  return {
    list: isOig ? OIG : isSam ? SAM : 'State or other list',
    row: (c) => {
      const g = (i: number) => (i < 0 ? '' : (c[i] ?? '').trim());
      if (at.back >= 0 && listDate(g(at.back))) return null; // reinstated
      const end = at.end >= 0 ? listDate(g(at.end)) : '';
      if (end && end < today) return null;
      return { last: g(at.last), first: g(at.first), business: g(at.business), npi: npiOf(g(at.npi)), dob: listDate(g(at.dob)), state: g(at.state), type: g(at.type), date: listDate(g(at.date)) };
    },
  };
}

interface Person { key: string; who: string; last: string; first: string; npi: string; dob: string }
interface Group { key: string; who: string; names: string[]; npi: string }

const splitName = (full: string): { last: string; first: string } => {
  if (full.includes(',')) { const [last, first = ''] = full.split(','); return { last, first: first.trim().split(/\s+/)[0] ?? '' }; }
  const w = plain(full).split(' ').filter(Boolean);
  return { last: w.length > 1 ? w[w.length - 1] : '', first: w[0] ?? '' };
};

/** Whole last name, and each half of a double one. */
const lastKeys = (last: string): string[] => {
  const parts = plain(last).split(/[ -]/).filter((x) => x.length > 2);
  return [...new Set([squash(last), ...(parts.length > 1 ? parts : [])])].filter(Boolean);
};

/** Compares rows with our people and groups. Returns the comparing function and the matches it fills. */
export function matcher(providers: Provider[], locations: Location[]) {
  const people: Person[] = providers.map((p) => ({
    key: `p:${p.provider_id}`, who: `${p.legal_last_name}, ${p.legal_first_name}`, last: p.legal_last_name, first: p.legal_first_name, npi: npiOf(p.individual_npi), dob: p.dob,
  }));
  const groups: Group[] = [];
  for (const l of locations) {
    groups.push({ key: `l:${l.location_id}`, who: l.group_name || l.service_location_name, names: [l.group_name, l.dba_name].map(company).filter((x) => x.length > 2), npi: npiOf(l.group_npi) });
    for (const o of l.ownership_interests ?? []) {
      const n = splitName(o.full_name);
      people.push({ key: `l:${l.location_id}`, who: `Owner ${o.full_name}`, ...n, npi: '', dob: '' });
    }
  }
  const byLast = new Map<string, Person[]>();
  const byNpi = new Map<string, Array<{ key: string; who: string }>>();
  const byCompany = new Map<string, Group[]>();
  const put = <T,>(m: Map<string, T[]>, k: string, v: T) => { if (k) m.set(k, [...(m.get(k) ?? []), v]); };
  for (const p of people) { lastKeys(p.last).forEach((k) => put(byLast, k, p)); put(byNpi, p.npi, p); }
  for (const g of groups) { g.names.forEach((n) => put(byCompany, n, g)); put(byNpi, g.npi, g); }
  const found = new Map<string, ExclusionMatch[]>();
  const add = (key: string, who: string, r: ListRow, why: string) => {
    const m: ExclusionMatch = { name: r.last ? `${r.last}, ${r.first}` : r.business, npi: r.npi, dob: r.dob, state: r.state, type: r.type, date: r.date, who, why };
    const cur = found.get(key) ?? [];
    if (!cur.some((x) => x.name === m.name && x.date === m.date && x.dob === m.dob && x.npi === m.npi && x.who === who)) found.set(key, [...cur, m]);
  };
  const check = (r: ListRow) => {
    const seen = new Set<string>();
    for (const x of r.npi ? byNpi.get(r.npi) ?? [] : []) { add(x.key, x.who, r, 'Same NPI'); seen.add(x.key + x.who); }
    if (r.last) {
      const first = squash(r.first);
      for (const k of lastKeys(r.last)) for (const p of byLast.get(k) ?? []) {
        if (seen.has(p.key + p.who)) continue;
        const mine = squash(p.first);
        const sameFirst = !!first && !!mine && (first === mine || ((first.length === 1 || mine.length === 1) && first[0] === mine[0]));
        if (!sameFirst || (r.dob && p.dob && r.dob !== p.dob)) continue; // someone else with the same name
        seen.add(p.key + p.who);
        const whole = squash(r.last) === squash(p.last);
        add(p.key, p.who, r, `${whole ? 'Same name' : 'Similar name'}${r.dob && p.dob ? ' and birth date' : ', birth date not known'}`);
      }
    } else if (r.business) for (const g of byCompany.get(company(r.business)) ?? []) if (!seen.has(g.key + g.who)) add(g.key, g.who, r, 'Same business name');
  };
  return { check, found };
}

export const isCleared = (c: ExclusionCheck): boolean => c.result === 'Clear' || c.decision === 'Not the same person';
export const needsDecision = (c: ExclusionCheck): boolean => c.result === 'Review' && !c.decision;
const latest = (cs: ExclusionCheck[] | undefined, list: string) => (cs ?? []).filter((c) => c.list === list).sort((a, b) => b.checked_on.localeCompare(a.checked_on))[0];

/** Keeps "OIG/SAM cleared" and its document in step, once both lists were checked in the last month. */
export function withClearance(p: Provider, today = todayIso()): Provider {
  const excluded = [OIG, SAM].some((x) => latest(p.exclusion_checks, x)?.decision === 'Excluded');
  if (excluded) return { ...p, oig_sam_cleared: 'No' };
  const ok = [OIG, SAM].every((x) => { const c = latest(p.exclusion_checks, x); return !!c && isCleared(c) && c.checked_on >= addDays(today, -CHECK_DAYS); });
  if (!ok) return p;
  const old: DocItem = p.documents.find((d) => d.doc_type === 'OIG/SAM Check') ?? { doc_type: 'OIG/SAM Check', file_present: true, expires_on: null, verified_at: null };
  return { ...p, oig_sam_cleared: 'Yes', documents: [...p.documents.filter((d) => d.doc_type !== 'OIG/SAM Check'), { ...old, file_present: true, verified_at: today }] };
}

const KEEP = 24; // two years of monthly checks per list
const withCheck = (cs: ExclusionCheck[] | undefined, c: ExclusionCheck): ExclusionCheck[] => {
  const same = [c, ...(cs ?? []).filter((x) => x.list === c.list && x.checked_on !== c.checked_on)].slice(0, KEEP);
  return [...same, ...(cs ?? []).filter((x) => x.list !== c.list)].sort((a, b) => b.checked_on.localeCompare(a.checked_on));
};
/** The same person was ruled out last time for these same list rows, so do not ask again. */
const settled = (cs: ExclusionCheck[] | undefined, list: string, matches: ExclusionMatch[]): boolean => {
  const id = (m: ExclusionMatch) => `${m.who}|${m.name}|${m.date}|${m.dob}|${m.npi}`;
  const ok = new Set((cs ?? []).filter((c) => c.list === list && c.decision === 'Not the same person').flatMap((c) => c.matches.map(id)));
  return matches.length > 0 && matches.every((m) => ok.has(id(m)));
};

export interface CheckResult { list: string; rows: number; providers: number; groups: number; review: number }

/** Checks every active provider, facility and owner against a downloaded list, and keeps a dated record on each. */
export async function runExclusionCheck(file: File, onProgress?: (done: number) => void): Promise<CheckResult> {
  const [allProviders, allLocations] = await Promise.all([db.providers.toArray(), db.locations.toArray()]);
  const providers = allProviders.filter((p) => !isTerminated(p));
  const locations = allLocations.filter((l) => !isTerminated(l));
  const m = matcher(providers, locations);
  let layout: Layout | null = null;
  let rows = 0;
  await readCsvRows(file, (c, n) => {
    if (n === 0) { layout = readLayout(c); return; }
    rows++;
    const r = layout!.row(c);
    if (r) m.check(r);
  }, onProgress);
  if (!layout) throw new ListError('This file is empty.');
  // A short file is a monthly supplement or a cut-off download: a "clear" from it would be false.
  const { list } = layout as Layout;
  if (list === OIG && rows < MIN_OIG_ROWS) throw new ListError(`This file has only ${rows.toLocaleString('en-US')} rows, so it is not the full OIG list. Download the full LEIE database, not a monthly supplement.`);
  if (rows === 0) throw new ListError('This file has no rows under its header.');
  const today = todayIso();
  const batch = newId();
  let review = 0;
  const make = (key: string, had: ExclusionCheck[] | undefined): ExclusionCheck => {
    const matches = m.found.get(key) ?? [];
    const known = settled(had, list, matches);
    if (matches.length && !known) review++;
    return { id: newId(), checked_on: today, list, file_name: file.name, result: matches.length ? 'Review' : 'Clear', matches, ...(known ? { decision: 'Not the same person' as const, decided_on: today } : {}) };
  };
  await db.transaction('rw', [db.providers, db.locations, db.audit_log], async () => {
    for (const { provider_id } of providers) {
      const p = await db.providers.get(provider_id);
      if (p) await upsert('providers', withClearance({ ...p, exclusion_checks: withCheck(p.exclusion_checks, make(`p:${provider_id}`, p.exclusion_checks)) }, today), 'import', undefined, batch);
    }
    for (const { location_id } of locations) {
      const l = await db.locations.get(location_id);
      if (l) await upsert('locations', { ...l, exclusion_checks: withCheck(l.exclusion_checks, make(`l:${location_id}`, l.exclusion_checks)) }, 'import', undefined, batch);
    }
    await logBatch('EXCLUSION_CHECK', batch, `${list}: ${providers.length} provider${providers.length === 1 ? '' : 's'}, ${locations.length} location${locations.length === 1 ? '' : 's'}, ${review} to review`, 'import', [
      { field: 'file', before: null, after: file.name }, { field: 'rows in list', before: null, after: rows }, { field: 'to review', before: null, after: review },
    ]);
  });
  return { list, rows, providers: providers.length, groups: locations.length, review };
}
/** The full LEIE holds tens of thousands of rows; a monthly supplement a few hundred. */
export const MIN_OIG_ROWS = 10_000;

export interface OpenMatch { owner: 'provider' | 'location'; id: string; name: string; check: ExclusionCheck }
/** Matches still waiting for a decision (only the newest check of each list counts). */
export function openMatches(providers: Provider[], locations: Location[]): OpenMatch[] {
  const newest = (cs: ExclusionCheck[] | undefined) => [...new Set((cs ?? []).map((c) => c.list))].map((l) => latest(cs, l)!).filter(needsDecision);
  return [
    ...providers.filter((p) => !isTerminated(p)).flatMap((p) => newest(p.exclusion_checks).map((check) => ({ owner: 'provider' as const, id: p.provider_id, name: `${p.legal_last_name}, ${p.legal_first_name}`, check }))),
    ...locations.filter((l) => !isTerminated(l)).flatMap((l) => newest(l.exclusion_checks).map((check) => ({ owner: 'location' as const, id: l.location_id, name: l.service_location_name || l.group_name, check }))),
  ];
}

export async function decideMatch(m: OpenMatch, decision: NonNullable<ExclusionCheck['decision']>): Promise<void> {
  const mark = (cs: ExclusionCheck[] | undefined) => (cs ?? []).map((c) => (c.id === m.check.id ? { ...c, decision, decided_on: todayIso() } : c));
  if (m.owner === 'provider') {
    const p = await db.providers.get(m.id);
    if (p) await upsert('providers', withClearance({ ...p, exclusion_checks: mark(p.exclusion_checks) }), 'ui');
  } else {
    const l = await db.locations.get(m.id);
    if (l) await upsert('locations', { ...l, exclusion_checks: mark(l.exclusion_checks) }, 'ui');
  }
}

/** How up to date one list is across active providers. `last` is the oldest check; '' when someone was never checked. */
export function checkState(providers: Provider[], list: string, today = todayIso()): { last: string; unchecked: number; due: boolean } {
  const active = providers.filter((p) => !isTerminated(p));
  const dates = active.map((p) => latest(p.exclusion_checks, list)?.checked_on ?? '');
  const unchecked = dates.filter((d) => !d || d < addDays(today, -CHECK_DAYS)).length;
  return { last: dates.filter(Boolean).sort()[0] ?? '', unchecked, due: unchecked > 0 };
}
