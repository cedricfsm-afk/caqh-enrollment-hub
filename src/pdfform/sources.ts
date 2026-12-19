import { fmtDate } from '../model/dates';
import type { Assignment, Location, Provider } from '../model/types';
import { LOCATION_FIELDS, PROVIDER_CARDS, type FieldKind } from '../workspace/fields';

/** A value the mapper can write into a PDF field. */
export interface Source {
  key: string; // e.g. 'provider.individual_npi'
  label: string;
  group: 'Provider' | 'Location' | 'Assignment' | 'Other';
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
  ...ASSIGNMENT_FIELDS.map((f): Source => ({ key: `assignment.${f.field}`, label: f.label, group: 'Assignment', kind: f.kind ?? 'text' })),
  { key: TODAY, label: "Today's date", group: 'Other', kind: 'date' },
];

const BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));
export const sourceByKey = (k: string): Source | undefined => BY_KEY.get(k);

export interface FillContext {
  provider: Provider;
  location: Location | null;
  assignment: Assignment | null;
  /** Decrypted only when a mapping uses provider.ssn_full. */
  ssnFull: string;
  today: string; // YYYY-MM-DD
}

const fmtSsn = (s: string) => (/^\d{9}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5)}` : s);

function raw(key: string, c: FillContext): unknown {
  const p = c.provider;
  const l = c.location;
  switch (key) {
    case TODAY: return c.today;
    case SSN_FULL: return fmtSsn(c.ssnFull);
    case 'provider.ssn_last4': return p.ssn_last4 ? `***-**-${p.ssn_last4}` : '';
    case 'provider.full_name':
      return [[p.legal_first_name, p.middle_name, p.legal_last_name, p.suffix].filter(Boolean).join(' '), p.degree].filter(Boolean).join(', ');
    case 'location.service_full_address':
      return l ? [l.service_address_1, l.service_address_2, `${l.service_city}, ${l.service_state} ${l.service_zip}`]
        .filter((x) => x && x.trim() !== ',').join(', ') : '';
  }
  const [obj, field] = key.split('.');
  const rec = obj === 'provider' ? p : obj === 'location' ? l : obj === 'assignment' ? c.assignment : null;
  return rec ? (rec as unknown as Record<string, unknown>)[field] : '';
}

/** Value as text for a PDF field. Dates print as MM/DD/YYYY; lists join with ", "; booleans as Yes/No. */
export function resolveText(key: string, c: FillContext): string {
  const v = raw(key, c);
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ');
  const s = String(v);
  return sourceByKey(key)?.kind === 'date' ? fmtDate(s) : s;
}

/** For checkboxes: Yes / true / X → checked. */
export const resolveBool = (key: string, c: FillContext): boolean =>
  /^(yes|y|true|x|1)$/i.test(resolveText(key, c).trim());
