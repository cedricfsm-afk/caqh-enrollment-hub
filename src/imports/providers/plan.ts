import { providerName } from '../../core/model/names';
import { guessType } from '../../credentialing/checklists/catalog';
import { headerReader, norm } from '../enrollments/columns';
import { readDate } from '../enrollments/read';
import { blankCaqhProfile, blankProvider } from '../../core/model/factories';
import { digitsOnly } from '../../core/model/ssn';
import { isTerminated, type Location, type Provider } from '../../core/model/types';
import { readState } from '../payers/plan';
import { similarNames } from '../../credentialing/readiness/duplicates';
import { isValidNpi } from '../../core/validation/npi';

/** Columns a provider list can have. `header` is the template column name. */
export const PROVIDER_FIELDS = [
  { key: 'last', header: 'Last_Name', label: 'Last name', also: ['Last', 'Legal Last Name', 'Provider Last Name', 'Surname'] },
  { key: 'first', header: 'First_Name', label: 'First name', also: ['First', 'Legal First Name', 'Provider First Name', 'Given Name'] },
  { key: 'full', header: 'Provider_Name', label: 'Name (one column)', also: ['Provider', 'Name', 'Full Name', 'Provider Full Name', 'Practitioner', 'Clinician'] },
  { key: 'middle', header: 'Middle_Name', label: 'Middle name', also: ['Middle', 'Middle Initial', 'MI', 'Provider Middle Name'] },
  { key: 'degree', header: 'Degree', label: 'Degree', also: ['Title', 'Credential', 'Credentials', 'Degree Suffix'] },
  { key: 'type', header: 'Provider_Type', label: 'Provider type', also: ['Type', 'Profession', 'Practitioner Type', 'Discipline'] },
  { key: 'npi', header: 'Individual_NPI', label: 'Individual NPI', also: ['NPI', 'Provider NPI', 'Type 1 NPI', 'NPI Type 1', 'Rendering NPI', 'NPI Number'] },
  { key: 'dob', header: 'DOB', label: 'Date of birth', also: ['Birth Date', 'Birthdate', 'Birthday'] },
  { key: 'gender', header: 'Gender', label: 'Gender', also: ['Sex'] },
  { key: 'specialty', header: 'Primary_Specialty', label: 'Primary specialty', also: ['Specialty', 'Speciality'] },
  { key: 'taxonomy', header: 'Primary_Taxonomy', label: 'Primary taxonomy', also: ['Taxonomy', 'Taxonomy Code', 'Primary Taxonomy Code'] },
  { key: 'location', header: 'Facility_Group_Name', label: 'Facility/Group name', also: ['Facility/Group', 'Facility', 'Facility Name', 'Group', 'Group Name', 'Location', 'Locations', 'Location Name', 'Service Location', 'Practice', 'Practice Name', 'Clinic', 'Clinic Name'] },
  { key: 'email', header: 'Email', label: 'Email', also: ['E-mail', 'Email Address', 'Provider Email'] },
  { key: 'phone', header: 'Phone', label: 'Cell phone', also: ['Cell', 'Mobile', 'Phone Number', 'Provider Phone'] },
  { key: 'licState', header: 'License_State', label: 'License state', also: ['State License State', 'State of License'] },
  { key: 'licNo', header: 'License_Number', label: 'License number', also: ['License', 'License No', 'License #', 'State License', 'State License Number'] },
  { key: 'licExp', header: 'License_Expiration', label: 'License expiration', also: ['License Exp', 'License Exp Date', 'License Expiration Date', 'License Expires', 'State License Exp'] },
  { key: 'dea', header: 'DEA_Number', label: 'DEA number', also: ['DEA', 'DEA No', 'DEA #'] },
  { key: 'deaState', header: 'DEA_State', label: 'DEA state', also: [] },
  { key: 'deaExp', header: 'DEA_Expiration', label: 'DEA expiration', also: ['DEA Exp', 'DEA Exp Date', 'DEA Expiration Date', 'DEA Expires'] },
  { key: 'carrier', header: 'Malpractice_Carrier', label: 'Malpractice carrier', also: ['Malpractice', 'Malpractice Insurance', 'Liability Carrier', 'Insurance Carrier'] },
  { key: 'policy', header: 'Malpractice_Policy_No', label: 'Malpractice policy number', also: ['Policy Number', 'Policy No', 'Malpractice Policy', 'Malpractice Policy Number'] },
  { key: 'perClaim', header: 'Malpractice_Per_Claim', label: 'Malpractice per claim', also: ['Per Claim', 'Per Occurrence'] },
  { key: 'aggregate', header: 'Malpractice_Aggregate', label: 'Malpractice aggregate', also: ['Aggregate'] },
  { key: 'malExp', header: 'Malpractice_Expiration', label: 'Malpractice expiration', also: ['Malpractice Exp', 'Malpractice Exp Date', 'Malpractice Expiration Date', 'Policy Expiration'] },
  { key: 'medicaid', header: 'Medicaid_ID', label: 'Medicaid ID', also: ['Medicaid', 'Medicaid Number'] },
  { key: 'ptan', header: 'Medicare_PTAN', label: 'Medicare PTAN', also: ['PTAN', 'Medicare', 'Medicare Number'] },
  { key: 'caqh', header: 'CAQH_ID', label: 'CAQH ID, if any', also: ['CAQH', 'CAQH Number', 'CAQH Provider ID'] },
] as const;
export type ProviderKey = (typeof PROVIDER_FIELDS)[number]['key'];
export type ProviderColumns = Partial<Record<ProviderKey, number>>;
export const PROVIDER_HEADERS = headerReader<ProviderKey>(PROVIDER_FIELDS);
/** The template leaves out the one-column name: it uses the last and first name columns. */
export const PROVIDER_TEMPLATE = PROVIDER_FIELDS.filter((f) => f.key !== 'full').map((f) => f.header);

export const nameProblem = (c: ProviderColumns): string | null =>
  (c.full === undefined && (c.last === undefined || c.first === undefined) ? 'Choose the columns with the last name and first name.' : null);

const TITLE = /^(md|do|np|pa|pa-c|fnp|fnp-c|fnp-bc|aprn|agnp|pmhnp|pmhnp-bc|crna|cnm|cns|rn|dnp|msn|phd|psyd|lcsw|lpc|lmhc|lmft|lcdc|dds|dmd|dc|dpm|od|pt|dpt|ot|otr|slp|aud|bcba|rbt|rd|pharmd)$/i;
/** "Rivera, Alicia M, MD" or "Alicia M Rivera MD" → its parts. */
export function splitName(text: string): { last: string; first: string; middle: string; degree: string } {
  const parts = text.replace(/\s+/g, ' ').split(',').map((s) => s.trim()).filter(Boolean);
  const titles: string[] = [];
  const isTitle = (s: string) => TITLE.test(s.replace(/\./g, ''));
  while (parts.length > 1 && parts.at(-1)!.split(' ').every(isTitle)) titles.unshift(parts.pop()!);
  const words = parts.at(-1)?.split(' ') ?? [];
  const tail: string[] = [];
  while (words.length > 1 && isTitle(words.at(-1)!)) tail.unshift(words.pop()!);
  if (parts.length) parts[parts.length - 1] = words.join(' ');
  const degree = [...tail, ...titles].join(', ');
  if (parts.length > 1) {
    const [first, ...middle] = parts.slice(1).join(' ').split(' ');
    return { last: parts[0], first, middle: middle.join(' '), degree };
  }
  return { last: words.length > 1 ? words.at(-1)! : words[0] ?? '', first: words.length > 1 ? words[0] : '', middle: words.slice(1, -1).join(' '), degree };
}

/** "$1,000,000" → "1000000", the way the app stores limits. Anything else stays as typed. */
export const money = (s: string): string => (/^[$\s\d,]+(\.00)?$/.test(s.trim()) ? digitsOnly(s.trim().replace(/\.00$/, '')) : s.trim());

export type ProviderKind = 'New' | 'Check' | 'Already here' | 'Same person' | 'Error';
export const PROVIDER_KINDS: ProviderKind[] = ['New', 'Check', 'Already here', 'Same person', 'Error'];
export type ProviderDecisions = Record<number, 'add' | 'skip'>;
export interface ProviderInput { rows: string[][]; headerRow: number; columns: ProviderColumns; decisions: ProviderDecisions; date1904: boolean }
export interface ProviderRow {
  row: number;
  kind: ProviderKind;
  name: string;
  npi: string;
  /** Why it stops, or what to know about it. */
  notes: string[];
  /** Everything but the id. Null when the row adds nobody. */
  provider: Omit<Provider, 'provider_id'> | null;
  locations: Location[];
  saves: boolean;
}

export const locationLabel = (l: Location): string => l.service_location_name || l.group_name || 'Untitled location';

/** The provider in the app that this one is, or may be. */
export function findKnown(p: Pick<Provider, 'individual_npi' | 'caqh_id' | 'legal_last_name' | 'legal_first_name'>, providers: Provider[]): { provider: Provider; sure: boolean } | null {
  const npi = p.individual_npi.trim(), caqh = p.caqh_id.trim();
  const sure = providers.find((x) => (npi && x.individual_npi.trim() === npi) || (caqh && x.caqh_id.trim() === caqh));
  if (sure) return { provider: sure, sure: true };
  // Two different NPIs are two people, however close the names are.
  const near = providers.find((x) => !(npi && x.individual_npi.trim()) && similarNames(p as Provider, x));
  return near ? { provider: near, sure: false } : null;
}

/** Sorts every filled row. Providers already in the app are never changed. */
export function planProviders({ rows, headerRow, columns, decisions, date1904 }: ProviderInput, providers: Provider[], locations: Location[]): ProviderRow[] {
  const out: ProviderRow[] = [];
  rows.forEach((r, i) => {
    if (i < headerRow || !r?.some((c) => c.trim())) return;
    const cell = (k: ProviderKey) => (columns[k] === undefined ? '' : (r[columns[k]!] ?? '').replace(/\s+/g, ' ').trim());
    const whole = splitName(cell('full'));
    const last = cell('last') || whole.last, first = cell('first') || whole.first;
    const row: ProviderRow = { row: i + 1, kind: 'Error', name: [last, first].filter(Boolean).join(', '), npi: cell('npi').replace(/[\s-]/g, ''), notes: [], provider: null, locations: [], saves: false };
    out.push(row);

    const date = (k: ProviderKey, label: string) => {
      const iso = readDate(cell(k), date1904);
      if (iso === null) row.notes.push(`${label} "${cell(k)}" is not a date.`);
      return iso ?? '';
    };
    const state = (k: ProviderKey, label: string) => {
      const s = readState(cell(k));
      if (cell(k) && !s) row.notes.push(`${label} "${cell(k)}" is not a state.`);
      return s ?? '';
    };
    if (!last || !first) row.notes.push('The last or first name is missing.');
    if (row.npi && !isValidNpi(row.npi)) row.notes.push(`NPI ${row.npi} is not a valid NPI. Check the digits.`);
    const typeText = cell('type');
    const degree = cell('degree') || whole.degree;
    const sex = cell('gender');
    const caqh = digitsOnly(cell('caqh'));
    const found: Partial<Provider> = {
      legal_last_name: last, legal_first_name: first, middle_name: cell('middle') || whole.middle, degree, individual_npi: row.npi,
      dob: date('dob', 'Date of birth'), gender: /^m$/i.test(sex) ? 'Male' : /^f$/i.test(sex) ? 'Female' : sex,
      primary_specialty: cell('specialty'), taxonomy_primary: cell('taxonomy').toUpperCase(),
      primary_license_state: state('licState', 'License state'), primary_license_number: cell('licNo'), primary_license_exp: date('licExp', 'License expiration'),
      dea_number: cell('dea'), dea_state: state('deaState', 'DEA state'), dea_exp: date('deaExp', 'DEA expiration'),
      malpractice_carrier: cell('carrier'), malpractice_policy_no: cell('policy'), malpractice_per_claim: money(cell('perClaim')),
      malpractice_aggregate: money(cell('aggregate')), malpractice_exp: date('malExp', 'Malpractice expiration'),
      medicaid_id: cell('medicaid'), ptan_medicare: cell('ptan'), caqh_id: caqh,
    };
    if (row.notes.length) return;

    // Locations by any of their names. A name that fits none, or several, is said and left out.
    for (const text of cell('location').split(/[;|\n]/).map((s) => s.trim()).filter(Boolean)) {
      const fits = locations.filter((l) => [l.service_location_name, l.group_name, l.dba_name].some((n) => n.trim() && norm(n) === norm(text)));
      const exact = fits.filter((l) => norm(l.service_location_name) === norm(text));
      const hit = fits.length === 1 ? fits[0] : exact.length === 1 ? exact[0] : null;
      if (hit) { if (!row.locations.includes(hit)) row.locations.push(hit); }
      else row.notes.push(fits.length ? `"${text}" fits ${fits.length} locations. Pick one on the provider page.` : `No location named "${text}". Add it later on the provider page.`);
    }

    const filled = Object.fromEntries(Object.entries(found).filter(([, v]) => v !== '')) as Partial<Provider>;
    const provider_type = guessType('', typeText);
    if (typeText && !provider_type) row.notes.push(`Provider type "${typeText}" is not on the list. Set it on the provider page.`);
    const { provider_id: _id, ...blank } = blankProvider('');
    void _id;
    row.provider = {
      ...blank, ...filled, ...(provider_type ? { provider_type } : {}), ...(caqh ? {} : { no_caqh: true }),
      ...(cell('email') || cell('phone') ? { caqh_profile: { ...blankCaqhProfile(), email: cell('email'), cell_phone: cell('phone') } } : {}),
      field_confidence: Object.fromEntries(Object.keys(filled).map((k) => [k, 'parsed' as const])),
    };

    // The same person on a second row, often for a second location.
    const twin = out.find((x) => x !== row && x.provider && (x.kind === 'New' || x.kind === 'Check')
      && (row.npi && x.npi ? row.npi === x.npi : norm(row.name) === norm(x.name)));
    if (twin) {
      row.kind = 'Same person';
      const extra = row.locations.filter((l) => !twin.locations.includes(l));
      twin.locations.push(...extra);
      row.notes.unshift(`Same person as row ${twin.row}.${extra.length ? ` ${extra.map(locationLabel).join(' and ')} is added there.` : ' Nothing to add.'}${norm(row.name) === norm(twin.name) ? '' : ' The names differ: check the NPI.'}`);
      row.provider = null;
      return;
    }
    const known = findKnown(row.provider, providers);
    if (known) {
      const who = `${providerName(known.provider)}${known.provider.individual_npi ? `, NPI ${known.provider.individual_npi}` : ''}${isTerminated(known.provider) ? ' (terminated)' : ''}`;
      const other = known.sure && !similarNames(row.provider as Provider, known.provider);
      row.kind = known.sure ? 'Already here' : 'Check';
      row.notes.unshift(known.sure ? `Already in the app as ${who}. Not changed.${other ? ' The names differ: check the NPI.' : ''}` : `Looks like ${who}.`);
      row.saves = !known.sure && decisions[row.row] === 'add';
      return;
    }
    row.kind = 'New';
    row.saves = true;
    if (!row.npi) row.notes.push('No NPI in the file. Add it later.');
  });
  return out;
}
