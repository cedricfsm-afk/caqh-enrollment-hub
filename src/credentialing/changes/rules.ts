import { addDays } from '../../core/model/dates';
import { LOCATION_FIELDS } from '../../core/model/fields';
import { locationName, providerName } from '../../core/model/names';
import { digitsOnly } from '../../core/model/ssn';
import { isTerminated, withoutCaqh, type ChangeNotice, type Enrollment, type Location, type Payer, type Provider, type RecordChange } from '../../core/model/types';
import { isInNetwork, isOpen } from '../enrollments/lifecycle';

export interface ChangeKind {
  id: string;
  label: string;
  /** Who it can happen to. */
  of: 'location' | 'provider' | 'both';
  /** Days Medicare gives physicians, other practitioners and their groups: 42 CFR 424.516(d). Some supplier types get less. */
  medicare: 30 | 90;
  /** The NPI Registry holds it, so it must be changed there too, within 30 days: 45 CFR 162.410(a)(4). */
  nppes?: boolean;
  /** Belongs to the whole group, so payers of every location under the same Tax ID are told. */
  group?: boolean;
  /** Facility fields whose edit means this kind. */
  fields?: ReadonlyArray<keyof Location & string>;
}

/** Strictest first: an edit that is several kinds at once counts as the first one. */
export const CHANGE_KINDS: ChangeKind[] = [
  { id: 'owner', label: 'Owner changed', of: 'location', medicare: 30, group: true, fields: ['ownership_interests'] },
  { id: 'address', label: 'Practice address changed', of: 'both', medicare: 30, nppes: true, fields: ['service_address_1', 'service_address_2', 'service_city', 'service_state', 'service_zip'] },
  { id: 'opened', label: 'New location opened', of: 'location', medicare: 30, group: true },
  { id: 'closed', label: 'Location closed', of: 'location', medicare: 30 },
  { id: 'legal', label: 'Legal or license action', of: 'both', medicare: 30, group: true },
  // Not one of the 30-day cases by itself, but it nearly always comes with a new owner or a new enrollment.
  { id: 'tax', label: 'Tax ID changed', of: 'location', medicare: 30, group: true, fields: ['ein_tin'] },
  { id: 'name', label: 'Name changed', of: 'both', medicare: 90, nppes: true, group: true, fields: ['group_name', 'dba_name'] },
  { id: 'signer', label: 'Authorized signer changed', of: 'location', medicare: 90, nppes: true, group: true, fields: ['authorized_signer_name'] },
  {
    id: 'billing', label: 'Billing or mailing address changed', of: 'location', medicare: 90, nppes: true,
    fields: ['billing_address_1', 'billing_city', 'billing_state', 'billing_zip', 'correspondence_address_1', 'correspondence_city', 'correspondence_state', 'correspondence_zip', 'payto_address_1', 'payto_city', 'payto_state', 'payto_zip'],
  },
  { id: 'phone', label: 'Phone, fax or email changed', of: 'both', medicare: 90, nppes: true, fields: ['service_phone', 'service_fax', 'service_email'] },
  { id: 'specialty', label: 'Specialty or license changed', of: 'provider', medicare: 90, nppes: true },
  { id: 'other', label: 'Something else changed', of: 'both', medicare: 90 },
];
export const kindOf = (id: string): ChangeKind => CHANGE_KINDS.find((k) => k.id === id) ?? CHANGE_KINDS[CHANGE_KINDS.length - 1];

/** Used until the user sets the payer's own number. */
export const CHANGE_DAYS = 30;
export const changeDays = (p: Payer): number => p.change_days ?? CHANGE_DAYS;

const words = (v: unknown): string => String(v ?? '').trim();
const plain = (v: unknown): string => words(v).toLowerCase().replace(/[\s.,()-]+/g, '');
const owners = (l: Location) => (l.ownership_interests ?? []).map((o) => o.full_name.trim()).filter(Boolean);
const ownersKey = (l: Location) => JSON.stringify((l.ownership_interests ?? []).map((o) => [plain(o.full_name), plain(o.ownership_pct)]).sort());

/**
 * What an edit of a facility changed that payers must hear about. Null when nothing did.
 * Filling in a blank is not a change: that is how a record gets completed.
 */
export function changeInEdit(before: Location, after: Location): { kind: string; what: string } | null {
  const label = new Map(LOCATION_FIELDS.map((f) => [f.field as string, f.label]));
  let kind = '';
  const what: string[] = [];
  for (const k of CHANGE_KINDS) {
    for (const f of k.fields ?? []) {
      if (f === 'ownership_interests') {
        if (!owners(before).length || ownersKey(before) === ownersKey(after)) continue;
        what.push(`Owners: ${owners(before).join(', ')} → ${owners(after).join(', ') || 'none'}`);
      } else {
        if (!words(before[f]) || plain(before[f]) === plain(after[f])) continue;
        what.push(`${label.get(f) ?? f}: ${words(before[f])} → ${words(after[f]) || 'blank'}`);
      }
      kind ||= k.id;
    }
  }
  return kind ? { kind, what: what.join('; ') } : null;
}

export interface TellInput { providers: Provider[]; locations: Location[]; enrollments: Enrollment[]; payers: Payer[] }
export type Subject = { location: Location; provider?: undefined } | { provider: Provider; location?: undefined };

/** Everyone who has this provider or facility on file, with the last day to tell them. Soonest first. */
export function whoToTell(s: Subject, kindId: string, happened_on: string, d: TellInput): ChangeNotice[] {
  const kind = kindOf(kindId);
  const active = new Set(d.providers.filter((p) => !isTerminated(p)).map((p) => p.provider_id));
  const tax = s.location && digitsOnly(s.location.ein_tin);
  const places = s.location && new Set([s.location.location_id, ...(kind.group && tax ? d.locations.filter((l) => digitsOnly(l.ein_tin) === tax).map((l) => l.location_id) : [])]);
  const ids = new Set(d.enrollments.filter((e) =>
    (places ? places.has(e.location_id) && active.has(e.provider_id) : e.provider_id === s.provider!.provider_id)
    && e.enrollment_action !== 'Termination' && (isInNetwork(e) || isOpen(e))).map((e) => e.payer_id));
  const notice = (id: string, name: string, days: number): ChangeNotice => ({ id, name, due: addDays(happened_on, days), told_on: '', reference: '' });
  const out = d.payers.filter((p) => ids.has(p.payer_id)).sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => notice(p.payer_id, p.name, p.payer_id === 'medicare' ? kind.medicare : changeDays(p)));
  if (kind.nppes && (s.location ? s.location.group_npi : s.provider.individual_npi).trim()) out.push(notice('nppes', 'NPI Registry (NPPES)', 30));
  if (s.provider && !withoutCaqh(s.provider) && s.provider.caqh_id.trim()) out.push(notice('caqh', 'CAQH profile', CHANGE_DAYS));
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

export interface ChangeRow {
  change: RecordChange;
  label: string;
  provider_id: string | null;
  location_id: string | null;
  who: string;
  pending: ChangeNotice[];
  /** Earliest day of those still to tell; '' when all are told. */
  due: string;
}

/** Every tracked change: the ones with someone left to tell first, by deadline. */
export function changeRows(providers: Provider[], locations: Location[]): ChangeRow[] {
  const row = (change: RecordChange, provider_id: string | null, location_id: string | null, who: string): ChangeRow => {
    const pending = change.notices.filter((n) => !n.told_on);
    return { change, label: kindOf(change.kind).label, provider_id, location_id, who, pending, due: pending.map((n) => n.due).sort()[0] ?? '' };
  };
  return [
    ...providers.flatMap((p) => (p.changes ?? []).map((c) => row(c, p.provider_id, null, providerName(p)))),
    ...locations.flatMap((l) => (l.changes ?? []).map((c) => row(c, null, l.location_id, locationName(l)))),
  ].sort((a, b) => Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due) || b.change.happened_on.localeCompare(a.change.happened_on));
}
/** A provider who left has nobody left to tell; a closed facility does. */
export const openChanges = (providers: Provider[], locations: Location[]): ChangeRow[] =>
  changeRows(providers.filter((p) => !isTerminated(p)), locations).filter((r) => r.due);
