import { headerReader, norm } from '../enrollments/columns';
import { readDate } from '../enrollments/read';
import { isLocationDefault } from '../../core/model/defaults';
import { LOCATION_DEFAULTS, blankLocation } from '../../core/model/factories';
import { digitsOnly } from '../../core/model/ssn';
import type { Location } from '../../core/model/types';
import { readState } from '../payers/plan';
import { locationLabel, money } from '../providers/plan';
import { isPoBox, normalizeAddress, sameAddress } from '../../credentialing/readiness/hygiene';
import { isValidNpi } from '../../core/validation/npi';
import { ADDRESS_GROUPS, applySameAsService, planFill, type FillConflict } from '../caqh/caqh-fill';
import { LOCATION_FIELDS, LOCATION_SECTIONS } from '../../core/model/fields';

export type LocationKey = (typeof LOCATION_FIELDS)[number]['field'];
export type LocationColumns = Partial<Record<LocationKey, number>>;

/** Other names a column can have, on top of the field's own label. */
const ALSO: Partial<Record<LocationKey, string[]>> = {
  group_name: ['Group', 'Group Name', 'Legal Name', 'Legal Business Name', 'Legal Entity Name', 'Organization', 'Organization Name', 'Company', 'Company Name', 'W-9 Name', 'Name on W-9'],
  dba_name: ['DBA', 'Doing Business As'],
  group_type: ['Group Type', 'Facility Type', 'Practice Type', 'Organization Type'],
  group_npi: ['NPI', 'Type 2 NPI', 'NPI Type 2', 'Facility NPI', 'Billing NPI', 'Organization NPI', 'Organizational NPI', 'Location NPI', 'NPI Number', 'Group NPI Number'],
  ein_tin: ['Tax ID', 'EIN', 'TIN', 'Tax ID Number', 'Tax Identification Number', 'Federal Tax ID', 'FEIN', 'Group Tax ID', 'TIN/EIN', 'EIN/TIN'],
  tax_classification: ['Tax Class', 'Tax Type', 'Entity Tax Classification', 'Federal Tax Classification', 'W-9 Tax Classification'],
  group_medicaid_number: ['Medicaid', 'Medicaid ID', 'Medicaid Number', 'Group Medicaid', 'Group Medicaid ID'],
  group_medicare_number: ['Medicare', 'Medicare Number', 'PTAN', 'Medicare PTAN', 'Group PTAN', 'Group Medicare', 'Group Medicare PTAN'],
  medicare_revalidation_due: ['Medicare Revalidation Due', 'Medicare Revalidation Date', 'Revalidation Due', 'Revalidation Due Date'],
  clia_number: ['CLIA', 'CLIA ID', 'CLIA No'],
  panel_id_or_ipa_site_code: ['Panel ID', 'IPA Site Code', 'Site Code'],
  authorized_signer_name: ['Authorized Signer', 'Signer', 'Authorized Official', 'Authorized Official Name', 'Signatory'],
  authorized_signer_title: ['Signer Title', 'Authorized Official Title'],
  cred_contact_name: ['Credentialing Contact', 'Contact', 'Contact Name', 'Contact Person'],
  cred_contact_title: ['Contact Title'],
  cred_contact_phone: ['Contact Phone'],
  cred_contact_fax: ['Contact Fax'],
  cred_contact_email: ['Contact Email', 'Credentialing Email'],
  group_license_number: ['License', 'License Number', 'Facility License', 'Facility License Number', 'Group License Number'],
  group_license_state: ['License State', 'Facility License State'],
  group_license_type: ['License Type', 'Facility License Type'],
  group_license_effective_date: ['License Effective', 'License Effective Date'],
  group_license_exp_date: ['License Expiration', 'License Expiration Date', 'License Exp', 'License Exp Date', 'Facility License Expiration'],
  group_malpractice_carrier: ['Liability Carrier', 'Insurance Carrier', 'Malpractice Carrier', 'Malpractice Insurance'],
  group_malpractice_policy_no: ['Policy Number', 'Policy No', 'Liability Policy Number', 'Malpractice Policy Number'],
  group_malpractice_effective_date: ['Policy Effective', 'Policy Effective Date', 'Liability Effective'],
  group_malpractice_exp_date: ['Policy Expiration', 'Policy Expiration Date', 'Liability Expiration', 'Malpractice Expiration'],
  group_malpractice_per_claim: ['Per Claim', 'Per Occurrence'],
  group_malpractice_aggregate: ['Aggregate'],
  service_location_name: ['Facility Group Name', 'Facility/Group', 'Facility', 'Facility Name', 'Location', 'Location Name', 'Service Location', 'Practice', 'Practice Name', 'Clinic', 'Clinic Name', 'Site', 'Site Name', 'Office Name', 'Name'],
  service_address_1: ['Address', 'Address 1', 'Address Line 1', 'Street', 'Street Address', 'Full Address', 'Service Address', 'Physical Address', 'Practice Address', 'Location Address', 'Facility Address'],
  service_address_2: ['Address 2', 'Address Line 2', 'Suite', 'Suite Number', 'Unit'],
  service_city: ['City', 'Practice City'],
  service_state: ['State', 'Practice State', 'ST'],
  service_zip: ['ZIP', 'ZIP Code', 'Service ZIP Code', 'Postal Code', 'Practice ZIP'],
  service_county: ['County'],
  service_phone: ['Phone', 'Phone Number', 'Telephone', 'Office Phone', 'Practice Phone', 'Main Phone', 'Facility Phone'],
  service_fax: ['Fax', 'Fax Number', 'Office Fax', 'Practice Fax'],
  service_email: ['Email', 'E-mail', 'Email Address', 'Office Email', 'Practice Email'],
  billing_address_1: ['Billing Address 1', 'Billing Street', 'Remit Address', 'Remittance Address'],
  billing_zip: ['Billing ZIP Code'],
  correspondence_address_1: ['Correspondence Address 1', 'Mailing Address', 'Mailing Address 1', 'Mailing Street'],
  correspondence_city: ['Mailing City'],
  correspondence_state: ['Mailing State'],
  correspondence_zip: ['Correspondence ZIP Code', 'Mailing ZIP', 'Mailing ZIP Code'],
  payto_address_1: ['Pay-to Address 1', 'Pay To Street', 'Payment Address'],
  payto_zip: ['Pay-to ZIP Code'],
  office_manager_name: ['Office Manager Name', 'Practice Manager', 'Manager', 'Administrator'],
  office_manager_phone: ['Manager Phone', 'Practice Manager Phone'],
  office_manager_fax: ['Manager Fax'],
  office_manager_email: ['Manager Email', 'Practice Manager Email'],
  after_hours_access: ['After Hours', 'After Hours Access'],
  handicap_accessible: ['ADA', 'ADA Accessible', 'Wheelchair Accessible', 'Handicap Access'],
  cultural_competency: ['Cultural Competency'],
  languages: ['Languages', 'Language', 'Languages Spoken'],
  practice_limitations: ['Limitations', 'Practice Limitations', 'Facility Limitations'],
};

const DEFS = new Map(LOCATION_FIELDS.map((f) => [f.field, f]));
/** Names and addresses first: they say which place a row is. Then the order of the Facility Info screen. */
const FIRST: LocationKey[] = ['service_location_name', 'group_name', 'dba_name', 'group_npi', 'ein_tin',
  ...LOCATION_SECTIONS.find((s) => s.title === 'Service location')!.fields.filter((f) => f !== 'service_location_name')];
const ORDER = [...new Set<LocationKey>([...FIRST, ...LOCATION_SECTIONS.flatMap((s) => s.fields), ...LOCATION_FIELDS.map((f) => f.field)])];
const label = (k: LocationKey): string => DEFS.get(k)!.label;

/** Columns a facility list can have: every box on the Facility Info form. `header` is the template column name. */
export const LOCATION_COLUMNS = ORDER.map((key) => ({
  key, label: label(key), header: label(key).replace(/[^A-Za-z0-9]+/g, '_'), also: ALSO[key] ?? [],
}));
export const LOCATION_HEADERS = headerReader<LocationKey>(LOCATION_COLUMNS);
export const LOCATION_TEMPLATE = LOCATION_COLUMNS.map((c) => c.header);

export const locationProblem = (c: LocationColumns): string | null =>
  ((['service_location_name', 'group_name', 'group_npi', 'ein_tin'] as const).some((k) => c[k] !== undefined) ? null
    : 'Choose the column with the location name or the group name.');

export type LocationKind = 'New' | 'Update' | 'Check' | 'No change' | 'Same place' | 'Error';
export const LOCATION_KINDS: LocationKind[] = ['New', 'Update', 'Check', 'No change', 'Same place', 'Error'];
/** fill = blank boxes only; replace = the file also wins where both have a value. */
export type LocationDecision = 'add' | 'fill' | 'replace' | 'skip';
export type LocationDecisions = Record<number, LocationDecision>;
export interface LocationInput { rows: string[][]; headerRow: number; columns: LocationColumns; decisions: LocationDecisions; date1904: boolean }
export interface LocationRow {
  row: number;
  kind: LocationKind;
  name: string;
  npi: string;
  ein: string;
  address: string;
  /** Why it stops, or what to know about it. */
  notes: string[];
  /** The location in the app this row is, or may be. */
  target: Location | null;
  /** Boxes where the app and the file both have a value, and they differ. */
  conflicts: FillConflict[];
  /** The record to write. An added one has no id yet. Null when nothing is written. */
  location: Location | null;
  saves: boolean;
}

/** Boxes to fill, as text. */
export type LocationPatch = Partial<Record<LocationKey, string>>;
const text = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')).trim();

const YES = /^(y|yes|true|x|1)$/i, NO = /^(n|no|false|0)$/i;
/** "123 Main St, Suite 4, Austin, TX 78701" → its parts, or null when it is only a street. */
export function splitAddress(s: string): { street: string; suite: string; city: string; state: string; zip: string } | null {
  // "Austin, TX 78701", then "Austin TX 78701".
  const m = [/^(.+),\s*([^,\d]+),\s*([A-Za-z][A-Za-z. ]*?),?\s+(\d{5}(?:-?\d{4})?)$/, /^(.+),\s*([^,\d]+?)\s+([A-Za-z]{2}),?\s+(\d{5}(?:-?\d{4})?)$/]
    .map((re) => s.match(re)).find((x) => x && readState(x[3]));
  if (!m) return null;
  const state = readState(m[3])!;
  const [street, ...suite] = m[1].split(',').map((p) => p.trim()).filter(Boolean);
  return { street, suite: suite.join(', '), city: m[2].trim(), state, zip: zipText(m[4]) };
}
/** Excel drops the zeros in front of a ZIP and the dash inside a ZIP+4. */
function zipText(s: string): string {
  const d = digitsOnly(s);
  if (!/^[\d-]+$/.test(s) || d.length < 3 || d.length > 9) return s;
  const full = d.padStart(d.length > 5 ? 9 : 5, '0');
  return full.length === 9 ? `${full.slice(0, 5)}-${full.slice(5)}` : full;
}

/** A billing or mailing address in the file decides whether it is the service address. */
function setSameFlags(patch: LocationPatch, service: Partial<Record<LocationKey, unknown>>): void {
  for (const g of ['billing', 'correspondence'] as const) {
    const a1 = patch[`${g}_address_1`];
    if (!a1) continue;
    const there = { a1, city: patch[`${g}_city`] ?? '', zip: patch[`${g}_zip`] ?? '' };
    const here = { a1: text(service.service_address_1), city: text(service.service_city), zip: text(service.service_zip) };
    const suite = { ...here, a1: [here.a1, text(service.service_address_2)].filter(Boolean).join(' ') };
    patch[`${g}_address_same`] = here.a1 && (sameAddress(here, there) || sameAddress(suite, there)) ? 'Yes' : 'No';
  }
}

/** One file row → the boxes it fills. Notes say what was left out; errors stop the row. */
function readRow(r: string[], columns: LocationColumns, date1904: boolean): { patch: LocationPatch; notes: string[]; errors: string[] } {
  const patch: LocationPatch = {}, notes: string[] = [], errors: string[] = [];
  for (const { key } of LOCATION_COLUMNS) {
    const at = columns[key];
    const raw = at === undefined ? '' : (r[at] ?? '').replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    const kind = DEFS.get(key)!.kind;
    let v = raw;
    if (key === 'group_npi') {
      v = raw.replace(/[\s-]/g, '');
      if (!isValidNpi(v)) errors.push(`Group NPI ${raw} is not a valid NPI. Check the digits.`);
    } else if (key === 'ein_tin') {
      // A solo owner's Tax ID can be their SSN. That is never read from a list, and not repeated here.
      if (/^\d{3}-\d{2}-\d{4}$/.test(raw)) { notes.push('The Tax ID is written like an SSN, so it was left out.'); continue; }
      v = digitsOnly(raw);
      if (v.length !== 9) errors.push(`Tax ID ${raw} does not have 9 digits.${v.length === 8 ? ' Excel may have dropped a 0 in front.' : ''}`);
    } else if (key.endsWith('_state')) {
      const s = readState(raw);
      if (!s) errors.push(`${label(key)} "${raw}" is not a state.`);
      v = s ?? '';
    } else if (key.endsWith('_zip')) v = zipText(raw);
    else if (key === 'service_county') v = raw.replace(/\s+county$/i, '');
    else if (key === 'group_malpractice_per_claim' || key === 'group_malpractice_aggregate') v = money(raw);
    else if (kind === 'date') {
      const iso = readDate(raw, date1904);
      if (iso === null) errors.push(`${label(key)} "${raw}" is not a date.`);
      v = iso ?? '';
    } else if (kind === 'yesno') {
      v = YES.test(raw) ? 'Yes' : NO.test(raw) ? 'No' : '';
      if (!v) notes.push(`${label(key)} "${raw}" is not Yes or No, so it was left out.`);
    } else if (kind === 'list') v = raw.split(/[,;/|]/).map((x) => x.trim()).filter(Boolean).join(', ');
    if (v) patch[key] = v;
  }

  // A whole address in the street column.
  for (const g of ['service', 'billing', 'correspondence', 'payto'] as const) {
    const k = { street: `${g}_address_1`, city: `${g}_city`, state: `${g}_state`, zip: `${g}_zip` } as const;
    const whole = patch[k.street] && !patch[k.city] && !patch[k.state] && !patch[k.zip] ? splitAddress(patch[k.street]!) : null;
    if (!whole) continue;
    Object.assign(patch, { [k.city]: whole.city, [k.state]: whole.state, [k.zip]: whole.zip });
    if (g === 'service' && whole.suite && !patch.service_address_2) Object.assign(patch, { service_address_1: whole.street, service_address_2: whole.suite });
    else patch[k.street] = [whole.street, whole.suite].filter(Boolean).join(', ');
  }
  setSameFlags(patch, patch);
  if (patch.service_address_1 && isPoBox(patch.service_address_1)) notes.push('The service address is a PO Box. Payers need a street address.');
  return { patch, notes, errors };
}

type Ids = Pick<Location, 'service_location_name' | 'group_name' | 'dba_name' | 'group_npi' | 'ein_tin' | 'service_address_1' | 'service_address_2' | 'service_city' | 'service_zip'>;
const eq = (a: string, b: string) => !!norm(a) && norm(a) === norm(b);
const street = (l: Ids) => normalizeAddress(l.service_address_1, l.service_address_2);
const differ = (a: string, b: string) => !!a && !!b && a !== b;

/** Same street, and the same suite unless one of them has none. */
function samePlace(a: Ids, b: Ids): boolean | null {
  const [x, y] = [street(a), street(b)];
  if (!a.service_address_1.trim() || !b.service_address_1.trim()) return null;
  if (differ(a.service_zip.slice(0, 5), b.service_zip.slice(0, 5))) return false;
  if ((!a.service_zip || !b.service_zip) && differ(norm(a.service_city), norm(b.service_city))) return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

/** Is this file row the location `l`? Null = no. `other` = another group in the same building. */
export function compareLocation(a: Ids, l: Ids): 'sure' | 'maybe' | 'other' | null {
  const einA = digitsOnly(a.ein_tin), einL = digitsOnly(l.ein_tin);
  const sameGroup = (!!einA && einA === einL) || (!!a.group_npi && a.group_npi === l.group_npi.trim());
  const otherGroup = !sameGroup && (differ(einA, einL) || differ(a.group_npi, l.group_npi.trim()));
  const place = samePlace(a, l);
  const name = eq(a.service_location_name, l.service_location_name);
  const twoNames = !!norm(a.service_location_name) && !!norm(l.service_location_name) && !name;
  const groupName = eq(a.group_name, l.group_name);
  if (name) return place === false || otherGroup ? 'maybe' : 'sure';
  if (place) return otherGroup ? 'other' : !twoNames && (sameGroup || groupName) ? 'sure' : 'maybe';
  if (place === false || otherGroup) return null;
  // No address to go by. A row about the group alone fits every location of that group.
  if (!norm(a.service_location_name)) return sameGroup || groupName ? 'sure' : null;
  return sameGroup || groupName || eq(a.service_location_name, l.group_name) || eq(a.service_location_name, l.dba_name) ? 'maybe' : null;
}

/** The typed value of a box: languages are a list, everything else is text. */
const typed = (p: LocationPatch): Partial<Location> => {
  const { languages, ...rest } = p;
  return { ...rest, ...(languages ? { languages: languages.split(', ') } : {}) } as Partial<Location>;
};
const confirming = (l: Location, keys: string[]): Location => {
  const add = keys.filter((k) => k in LOCATION_DEFAULTS);
  return add.length ? { ...l, confirmed_defaults: [...new Set([...(l.confirmed_defaults ?? []), ...add])] } : l;
};

/** A location that is not in the app yet. It gets its id when it is saved. */
export function newLocation(patch: LocationPatch): Location {
  const p = { ...patch };
  setSameFlags(p, p);
  return applySameAsService(confirming({ ...blankLocation(''), ...typed(p) }, Object.keys(p)));
}

/** What new values change on a location that is already in the app. */
export function mergeLocation(stored: Location, patch: LocationPatch, replace: boolean): { location: Location; filled: LocationKey[]; conflicts: FillConflict[] } {
  // "Same as service" boxes count as the address they stand for.
  const current = applySameAsService(stored);
  const p = { ...patch };
  if (!p.service_address_1) setSameFlags(p, current);
  // The same address written another way is not a change.
  const joined = (l: Partial<Record<LocationKey, unknown>>) => normalizeAddress(text(l.service_address_1), text(l.service_address_2));
  if (p.service_address_1 && joined(p) === joined(current)) { delete p.service_address_1; delete p.service_address_2; }
  for (const k of Object.keys(p) as LocationKey[]) {
    if (/_address_1$/.test(k) && normalizeAddress(p[k]!) === normalizeAddress(text(current[k]))) delete p[k];
    else if (norm(p[k]!) === norm(text(current[k]))) delete p[k];
  }
  // An app default nobody has confirmed gives way to the file.
  const base = { ...current, languages: text(current.languages) } as unknown as Location;
  for (const k of Object.keys(p)) if (isLocationDefault(current, k)) Object.assign(base, { [k]: '' });
  const plan = planFill(base, p as Partial<Record<keyof Location, string>>);
  const updates = plan.updates as LocationPatch;
  let conflicts = plan.conflicts;
  // planFill lets a new street bring its own city. Without a street in the file, what is typed here stays.
  for (const g of ADDRESS_GROUPS) {
    if (p[g.street as LocationKey]) continue;
    for (const f of g.fields as LocationKey[]) {
      if (!updates[f] || !text(current[f]) || f.endsWith('_same')) continue;
      conflicts = [...conflicts, { field: f, label: label(f), current: text(current[f]), incoming: updates[f]! }];
      delete updates[f];
    }
  }
  // Where the streets differ, the rest of that address stays with its own street.
  if (!replace) {
    for (const g of ADDRESS_GROUPS) {
      if (conflicts.some((c) => c.field === g.street)) for (const f of g.fields) delete updates[f as LocationKey];
    }
  } else {
    for (const c of conflicts) updates[c.field as LocationKey] = c.incoming;
    conflicts = [];
  }
  const filled = Object.keys(updates) as LocationKey[];
  const location = filled.length ? applySameAsService(confirming({ ...stored, ...typed(updates) }, filled)) : stored;
  return { location, filled, conflicts };
}

const list = (items: string[], max = 6) => (items.length > max ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', '));

/** Sorts every filled row. What the app already has is kept unless the user picks the file for that row. */
export function planLocations({ rows, headerRow, columns, decisions, date1904 }: LocationInput, locations: Location[]): LocationRow[] {
  const out: LocationRow[] = [];
  /** Location id → the row that already writes to it. */
  const taken = new Map<string, number>();
  rows.forEach((r, i) => {
    if (i < headerRow || !r?.some((c) => c.trim())) return;
    const { patch, notes, errors } = readRow(r, columns, date1904);
    const ids: Ids = { ...blankLocation(''), ...typed(patch) };
    const row: LocationRow = {
      row: i + 1, kind: 'Error', name: patch.service_location_name || patch.group_name || patch.dba_name || '', npi: patch.group_npi ?? '', ein: patch.ein_tin ?? '',
      address: [patch.service_address_1, patch.service_address_2, patch.service_city, [patch.service_state, patch.service_zip].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      notes: [...errors, ...notes], target: null, conflicts: [], location: null, saves: false,
    };
    out.push(row);
    if (errors.length) return;
    if (!row.name && !row.npi && !row.ein) { row.notes.unshift('No name, NPI or Tax ID in this row.'); return; }

    const decision = decisions[row.row];
    const found = locations.map((l) => ({ l, how: compareLocation(ids, l) }));
    const sure = found.filter((x) => x.how === 'sure').map((x) => x.l);
    // The name settles it when a group has several rows at one address.
    const best = sure.filter((l) => eq(ids.service_location_name, l.service_location_name));
    const hits = best.length ? best : sure;
    if (hits.length > 1) {
      row.notes.unshift(`Fits ${hits.length} locations: ${list(hits.map(locationLabel), 3)}. Add the location name or address to say which one.`);
      return;
    }
    const maybe = hits[0] ? undefined : found.find((x) => x.how === 'maybe')?.l;
    row.target = hits[0] ?? maybe ?? null;

    if (row.target && !(maybe && decision === 'add')) {
      const t = row.target;
      const before = taken.get(t.location_id);
      const m = mergeLocation(t, patch, decision === 'replace');
      row.conflicts = m.conflicts;
      if (maybe && !decision) {
        row.kind = 'Check';
        row.notes.unshift(`${samePlace(ids, t) ? 'Same address as' : eq(ids.service_location_name, t.service_location_name) ? 'Same name as' : 'May be'} ${locationLabel(t)}${t.service_address_1 ? `, ${t.service_address_1}` : ''}.`);
        return;
      }
      if (before !== undefined && decision !== 'skip') {
        row.kind = maybe ? 'Check' : 'Same place';
        row.notes.unshift(`Same place as row ${before}, which is used. This row is not.`);
        return;
      }
      row.kind = maybe ? 'Check' : m.filled.length || m.conflicts.length ? 'Update' : 'No change';
      if (decision === 'skip') { row.notes.unshift(`Skipped. ${locationLabel(t)} stays as it is.`); return; }
      row.notes.unshift(m.filled.length
        ? `${locationLabel(t)} is in the app. ${decision === 'replace' ? 'Changes' : 'Fills'} ${m.filled.length}: ${list(m.filled.map(label))}.`
        : `${locationLabel(t)} is in the app. ${m.conflicts.length ? 'No blank boxes to fill.' : 'Nothing new in this row.'}`);
      taken.set(t.location_id, row.row);
      if (m.filled.length) { row.location = m.location; row.saves = true; }
      return;
    }

    if (!row.name) { row.notes.unshift('No location or group name, and no location in the app has this NPI or Tax ID.'); return; }
    const twin = out.find((x) => x !== row && x.saves && x.location && !x.location.location_id && compareLocation(ids, x.location) === 'sure');
    if (twin) {
      row.kind = 'Same place';
      row.notes.unshift(`Same place as row ${twin.row}, which is used. This row is not.`);
      return;
    }
    const near = out.find((x) => x !== row && x.saves && x.location && !x.location.location_id && compareLocation(ids, x.location) === 'maybe'
      && (samePlace(ids, x.location) || eq(ids.service_location_name, x.location.service_location_name)));
    const other = found.find((x) => x.how === 'other')?.l;
    row.kind = maybe ? 'Check' : 'New';
    if (maybe) row.notes.unshift('Added as a new location.');
    if (near) row.notes.push(`Close to row ${near.row}. Both are added.`);
    if (other) row.notes.push(`${locationLabel(other)}, another group, is at this address too.`);
    if (!patch.service_address_1) row.notes.push('No service address in the file. Add it later.');
    if (!patch.group_npi) row.notes.push('No group NPI in the file. Add it later.');
    row.location = newLocation(patch);
    row.saves = true;
  });
  return out;
}
