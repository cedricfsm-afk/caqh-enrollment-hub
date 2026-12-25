import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { fmtDate } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import { digitsOnly, maskSsn } from '../../core/model/ssn';
import { isTerminated, type Location, type OwnershipInterest } from '../../core/model/types';
import { LOCATION_FIELDS, locationFieldLabel } from '../../core/model/fields';

/** Details that belong to the group, not to one site: license, liability, signer and owners. */
export const GROUP_LEVEL = [
  'authorized_signer_name', 'authorized_signer_title',
  'group_license_number', 'group_license_state', 'group_license_type', 'group_license_effective_date', 'group_license_exp_date',
  'group_malpractice_carrier', 'group_malpractice_policy_no', 'group_malpractice_effective_date', 'group_malpractice_exp_date',
  'group_malpractice_per_claim', 'group_malpractice_aggregate', 'ownership_interests',
] as const satisfies ReadonlyArray<keyof Location>;
export type GroupField = (typeof GROUP_LEVEL)[number];

/** Text that is equal when two owner lists say the same thing (row ids and encryption noise left out). */
const ownersKey = (o: OwnershipInterest[] | undefined) =>
  JSON.stringify((o ?? []).map((x) => [x.full_name, x.address, x.ownership_pct, x.interest_type, x.relationship, x.ssn_last4]));
const same = (f: GroupField, a: Location, b: Location): boolean =>
  (f === 'ownership_interests' ? ownersKey(a[f]) === ownersKey(b[f]) : String(a[f] ?? '').trim() === String(b[f] ?? '').trim());

export const groupFieldLabel = (f: GroupField): string => (f === 'ownership_interests' ? 'Owners' : locationFieldLabel(f));
const DATES = new Set(LOCATION_FIELDS.filter((f) => f.kind === 'date').map((f) => f.field));
export function groupFieldText(f: GroupField, l: Location): string {
  if (f === 'ownership_interests') {
    return (l[f] ?? []).map((o) => [o.full_name || 'Unnamed', o.ownership_pct && `${o.ownership_pct}%`, o.ssn_last4 && maskSsn(o.ssn_last4)].filter(Boolean).join(' ')).join('; ');
  }
  const v = String(l[f] ?? '');
  return DATES.has(f) ? fmtDate(v) : v;
}

/** Group-level fields this edit changed. */
export const changedGroupFields = (before: Location, after: Location): GroupField[] => GROUP_LEVEL.filter((f) => !same(f, before, after));

export interface CopyTarget { location: Location; fields: GroupField[] }
/** Other locations under the same Tax ID where at least one changed field still differs. */
export function copyTargets(saved: Location, changed: GroupField[], all: Location[]): CopyTarget[] {
  const ein = digitsOnly(saved.ein_tin);
  if (!ein || !changed.length) return [];
  return all.filter((l) => l.location_id !== saved.location_id && !isTerminated(l) && digitsOnly(l.ein_tin) === ein)
    .map((location) => ({ location, fields: changed.filter((f) => !same(f, saved, location)) }))
    .filter((t) => t.fields.length);
}

/** Copies the previewed fields onto the picked locations, all in one transaction. */
export async function copyGroupFields(saved: Location, targets: CopyTarget[]): Promise<void> {
  await db.transaction('rw', db.locations, db.audit_log, async () => {
    for (const t of targets) {
      const now = await db.locations.get(t.location.location_id);
      if (!now) continue;
      const patch = Object.fromEntries(t.fields.map((f) => [f,
        f === 'ownership_interests' ? (saved[f] ?? []).map((o) => ({ ...o, id: newId() })) : saved[f] ?? '']));
      await upsert('locations', { ...now, ...patch }, 'ui');
    }
  });
}
