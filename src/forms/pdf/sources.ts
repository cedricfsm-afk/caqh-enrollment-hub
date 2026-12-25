import { fmtDate } from '../../core/model/dates';
import { forState } from '../../core/model/credentials';
import { digitsOnly } from '../../core/model/ssn';
import { FILL_DEFAULTS, blankProvider } from '../../core/model/factories';
import type { Assignment, CaqhPracticeLocation, Location, Provider } from '../../core/model/types';
import { EXTRA_BY_KEY, EXTRA_SOURCES } from './caqh-sources';
import { LOCATION_FIELDS, PROVIDER_CARDS, type FieldKind } from '../../core/model/fields';

/** A value the mapper can write into a PDF field. */
export interface Source {
  key: string; // e.g. 'provider.individual_npi'
  label: string;
  group: 'Provider' | 'CAQH details' | 'Location' | 'Assignment' | 'Other';
  kind: FieldKind;
}

export const SSN_FULL = 'provider.ssn_full';
export const TODAY = 'today_date';

const ASSIGNMENT_FIELDS: Array<{ field: keyof Assignment & string; label: string; kind?: FieldKind }> = [
  { field: 'is_primary_location', label: 'Primary location', kind: 'yesno' },
  { field: 'office_hours', label: 'Office hours' },
  { field: 'accepting_new_patients', label: 'Accepting new patients', kind: 'yesno' },
  { field: 'location_effective_date', label: 'Location effective date', kind: 'date' },
  { field: 'location_status', label: 'Location status' },
];

export const SOURCES: Source[] = [
  { key: 'provider.full_name', label: 'Full name (First M Last, Degree)', group: 'Provider', kind: 'text' },
  ...PROVIDER_CARDS.flatMap((c) => c.fields).map((f): Source => ({
    key: `provider.${f.field}`, label: f.label, group: 'Provider', kind: f.kind ?? 'text',
  })),
  { key: 'provider.ssn_last4', label: 'SSN (masked ***-**-1234)', group: 'Provider', kind: 'text' },
  { key: SSN_FULL, label: 'SSN (FULL, unmasked)', group: 'Provider', kind: 'text' },
  { key: 'location.service_full_address', label: 'Service address (one line)', group: 'Location', kind: 'text' },
  ...LOCATION_FIELDS.map((f): Source => ({ key: `location.${f.field}`, label: f.label, group: 'Location', kind: f.kind ?? 'text' })),
  ...EXTRA_SOURCES.map((s): Source => ({ key: s.key, label: s.label, group: s.group, kind: 'text' })),
  ...ASSIGNMENT_FIELDS.map((f): Source => ({ key: `assignment.${f.field}`, label: f.label, group: 'Assignment', kind: f.kind ?? 'text' })),
  { key: TODAY, label: "Today's date", group: 'Other', kind: 'date' },
];

const BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));

/**
 * A mapping value is a source key, optionally with "=Value" for a checkbox that is ticked only when the
 * source equals that value (e.g. "provider.gender=Female"; "a|b" = either). "const:Text" writes fixed text.
 */
export const splitKey = (k: string): { base: string; want: string | null } => {
  if (k.startsWith('const:')) return { base: k, want: null };
  const i = k.indexOf('=');
  return i < 0 ? { base: k, want: null } : { base: k.slice(0, i), want: k.slice(i + 1) };
};
export const sourceByKey = (k: string): Source | undefined => BY_KEY.get(splitKey(k).base);
/** Words for a mapping value in the field list. */
export function describeKey(k: string): string {
  const { base, want } = splitKey(k);
  if (base.startsWith('const:')) return `Fixed text "${base.slice(6)}"`;
  const s = BY_KEY.get(base);
  const name = s ? `${s.label} (${s.key})` : base;
  return want === null ? name : `${name} is ${want.split('|').join(' or ')}`;
}

export interface FillContext {
  /** null = a form for the facility or group alone. */
  provider: Provider | null;
  location: Location | null;
  assignment: Assignment | null;
  /** The provider's CAQH practice location matching `location` (see matchCaqhLocation). */
  caqhLocation?: CaqhPracticeLocation | null;
  /** Decrypted only when a mapping uses provider.ssn_full. */
  ssnFull: string;
  today: string; // YYYY-MM-DD
}


function raw(key: string, c: FillContext): unknown {
  if (key.startsWith('const:')) return key.slice(6);
  // No provider: their boxes stay blank, defaults and clean-record answers included.
  if (!c.provider && /^(provider|caqh|assignment)\./.test(key)) return '';
  // License and DEA fields follow the location's state.
  const p = forState(c.provider ?? blankProvider(''), c.location?.service_state);
  const extra = EXTRA_BY_KEY.get(key);
  if (extra) return extra.get({ provider: p, location: c.location, assignment: c.assignment, caqhLocation: c.caqhLocation ?? null });
  const l = c.location;
  switch (key) {
    case TODAY: return c.today;
    case SSN_FULL: return digitsOnly(c.ssnFull); // digits only, no dashes
    case 'location.ein_tin': return digitsOnly(l?.ein_tin);
    case 'provider.ssn_last4': return p.ssn_last4 ? `***-**-${p.ssn_last4}` : '';
    case 'provider.full_name':
      return [[p.legal_first_name, p.middle_name, p.legal_last_name, p.suffix].filter(Boolean).join(' '), p.degree].filter(Boolean).join(', ');
    case 'location.service_full_address':
      return l ? [l.service_address_1, l.service_address_2, `${l.service_city}, ${l.service_state} ${l.service_zip}`]
        .filter((x) => x && x.trim() !== ',').join(', ') : '';
  }
  const [obj, field] = key.split('.');
  const rec = obj === 'provider' ? p : obj === 'location' ? l : obj === 'assignment' ? c.assignment : null;
  if (!rec) return '';
  const v = (rec as unknown as Record<string, unknown>)[field];
  const blank = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.filter(Boolean).length);
  return blank && key in FILL_DEFAULTS ? FILL_DEFAULTS[key] : v;
}

/** Value as text for a PDF field. Dates print as MM-DD-YYYY; Tax ID and SSN as digits only; lists join with ", "; booleans as Yes/No. */
export function resolveText(key: string, c: FillContext): string {
  key = splitKey(key).base;
  const v = raw(key, c);
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ');
  const s = String(v);
  return sourceByKey(key)?.kind === 'date' ? fmtDate(s) : s;
}

/** For checkboxes: Yes / true / X → checked; with "=Value", checked only when the source equals Value. */
export function resolveBool(key: string, c: FillContext): boolean {
  const { want } = splitKey(key);
  const v = resolveText(key, c).trim().toLowerCase();
  if (want !== null) return !!v && want.split('|').some((w) => w.trim().toLowerCase() === v);
  return /^(yes|y|true|x|1)$/.test(v);
}
