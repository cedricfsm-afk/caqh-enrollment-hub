import { mergeProfiles } from '../../core/model/caqh-profile';
import { db } from '../../core/db/db';
import { remove, upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import { cdsList } from '../../core/model/credentials';
import type { DocItem, Enrollment, Provider, StateRegistration } from '../../core/model/types';
import { PROVIDER_CARDS } from '../../core/model/fields';
import { normalizeAddress } from './hygiene';
import { DUP_IGNORED_KEY } from './batch';
import { addPlans } from '../enrollments/plans';

export type Side = 'keep' | 'drop';

/** Scalar fields the merge window lets the user pick, plus `ssn` (ciphertext + last 4 together). */
export const MERGE_FIELDS: Array<{ field: keyof Provider | 'ssn'; label: string }> = [
  ...PROVIDER_CARDS.flatMap((c) => c.fields.map((f) => ({ field: f.field, label: f.label }))),
  { field: 'ssn', label: 'SSN' },
];

const show = (p: Provider, f: keyof Provider | 'ssn'): string => {
  if (f === 'ssn') return p.ssn_last4 ? `***-**-${p.ssn_last4}` : '';
  const v = p[f];
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
};
export const displayValue = show;

/** Fields whose shown values differ between the two records. */
export const differingFields = (a: Provider, b: Provider) => MERGE_FIELDS.filter(({ field }) => show(a, field) !== show(b, field));

/** Default pick per field: the kept record's value, unless it is blank and the other one isn't. */
export function defaultChoices(keep: Provider, drop: Provider): Record<string, Side> {
  const out: Record<string, Side> = {};
  for (const { field } of differingFields(keep, drop)) out[field] = !show(keep, field).trim() && show(drop, field).trim() ? 'drop' : 'keep';
  return out;
}

function mergeDocs(a: DocItem[], b: DocItem[]): DocItem[] {
  const byType = new Map(a.map((d) => [d.doc_type, d]));
  for (const d of b) {
    const cur = byType.get(d.doc_type);
    if (!cur || (!cur.file_present && d.file_present)) byType.set(d.doc_type, d);
  }
  return [...byType.values()];
}

/** Builds the merged record without writing anything. */
export function mergedProvider(keep: Provider, drop: Provider, choices: Record<string, Side>): Provider {
  const out: Provider = { ...keep, field_confidence: { ...keep.field_confidence } };
  const rec = out as unknown as Record<string, unknown>;
  for (const [field, side] of Object.entries(choices)) {
    if (side !== 'drop') continue;
    if (field === 'ssn') { out.ssn_encrypted = drop.ssn_encrypted; out.ssn_last4 = drop.ssn_last4; continue; }
    rec[field] = (drop as unknown as Record<string, unknown>)[field];
    if (drop.field_confidence[field]) out.field_confidence[field] = drop.field_confidence[field];
    else delete out.field_confidence[field];
  }
  const workKey = (w: Provider['work_history'][number]) => `${w.organization.trim().toLowerCase()}|${w.start_date}`;
  const seen = new Set(out.work_history.map(workKey));
  const ids = new Set(out.work_history.map((w) => w.id));
  out.work_history = [...out.work_history, ...drop.work_history.filter((w) => !seen.has(workKey(w))).map((w) => (ids.has(w.id) ? { ...w, id: newId() } : w))];
  out.documents = mergeDocs(keep.documents, drop.documents);
  const locKey = (c: Provider['caqh_practice_locations'][number]) => `${normalizeAddress(c.address_1)}|${c.zip.slice(0, 5)}`;
  const locs = new Set(out.caqh_practice_locations.map(locKey));
  out.caqh_practice_locations = [...out.caqh_practice_locations, ...drop.caqh_practice_locations.filter((c) => !locs.has(locKey(c)))];
  const licKey = (l: NonNullable<Provider['licenses']>[number]) => `${l.state}|${l.number.trim().toUpperCase()}`;
  const lics = new Set((out.licenses ?? []).map(licKey));
  out.licenses = [...(keep.licenses ?? []), ...(drop.licenses ?? []).filter((l) => !lics.has(licKey(l)))];
  const regs = (a: StateRegistration[], b: StateRegistration[]) => {
    const has = new Set(a.map((r) => `${r.state}|${r.number.trim().toUpperCase()}`));
    return [...a, ...b.filter((r) => !has.has(`${r.state}|${r.number.trim().toUpperCase()}`)).map((r) => ({ ...r, id: newId() }))];
  };
  if (keep.dea_registrations || drop.dea_registrations) out.dea_registrations = regs(keep.dea_registrations ?? [], drop.dea_registrations ?? []);
  if (cdsList(drop).length) out.cds_registrations = regs(cdsList(keep), cdsList(drop));
  if (!out.provider_type && drop.provider_type) out.provider_type = drop.provider_type;
  if (drop.exclusion_checks?.length) out.exclusion_checks = [...(keep.exclusion_checks ?? []), ...drop.exclusion_checks].sort((a, b) => b.checked_on.localeCompare(a.checked_on));
  if (drop.verifications?.length) out.verifications = [...(keep.verifications ?? []), ...drop.verifications];
  for (const k of ['claims', 'board_actions', 'courses'] as const) if (drop[k]?.length) Object.assign(out, { [k]: [...(keep[k] ?? []), ...drop[k]] });
  const hospitals = new Set((keep.hospital_privileges ?? []).map((h) => h.hospital_name.trim().toLowerCase()));
  if (drop.hospital_privileges?.length) out.hospital_privileges = [...(keep.hospital_privileges ?? []), ...drop.hospital_privileges.filter((h) => !hospitals.has(h.hospital_name.trim().toLowerCase()))];
  if (drop.course_goals?.length) out.course_goals = [...(keep.course_goals ?? []), ...drop.course_goals.filter((g) => !keep.course_goals?.some((x) => x.state === g.state))];
  if (!out.dea_training && drop.dea_training) out.dea_training = drop.dea_training;
  if (drop.changes?.length) out.changes = [...(keep.changes ?? []), ...drop.changes];
  if (!(out.malpractice_policies ?? []).length) out.malpractice_policies = drop.malpractice_policies ?? [];
  if (drop.caqh_profile) out.caqh_profile = mergeProfiles(keep.caqh_profile, drop.caqh_profile);
  if (choices.languages !== 'drop') out.languages = [...new Set([...keep.languages, ...drop.languages])];
  return out;
}

/** The kept enrollment plus the other record's call notes, past rounds and plans. */
const withTrail = (keep: Enrollment, drop: Enrollment): Enrollment => ({
  ...keep,
  follow_ups: [...(keep.follow_ups ?? []), ...(drop.follow_ups ?? [])].sort((a, b) => b.date.localeCompare(a.date)),
  history: [...(keep.history ?? []), ...(drop.history ?? [])].sort((a, b) => b.closed_on.localeCompare(a.closed_on)),
  ...(drop.plans?.length ? { plans: addPlans(keep.plans, drop.plans) } : {}),
});

/**
 * Merges `drop` into `keep`: writes the merged provider (audit action MERGE), moves the dropped
 * record's assignments and enrollments over where the kept one has none for that location / payer, and all its logins and files,
 * then deletes the dropped provider and its leftover rows. One transaction.
 */
export async function mergeProviders(keep: Provider, drop: Provider, choices: Record<string, Side>): Promise<void> {
  const merged = mergedProvider(keep, drop, choices);
  await db.transaction('rw', [db.providers, db.locations, db.assignments, db.enrollments, db.logins, db.doc_files, db.audit_log, db.meta], async () => {
    const [ka, da, ke, de] = await Promise.all([
      db.assignments.where('provider_id').equals(keep.provider_id).toArray(),
      db.assignments.where('provider_id').equals(drop.provider_id).toArray(),
      db.enrollments.where('provider_id').equals(keep.provider_id).toArray(),
      db.enrollments.where('provider_id').equals(drop.provider_id).toArray(),
    ]);
    await upsert('providers', merged, 'ui', 'MERGE');
    const hasLoc = new Set(ka.map((a) => a.location_id));
    const hasPrimary = ka.some((a) => a.is_primary_location);
    for (const a of da) {
      if (!hasLoc.has(a.location_id)) {
        await upsert('assignments', { ...a, provider_id: keep.provider_id, is_primary_location: a.is_primary_location && !hasPrimary }, 'ui', 'MERGE');
      }
      await remove('assignments', [drop.provider_id, a.location_id], 'ui');
    }
    const hasEnr = new Set(ke.map((e) => `${e.location_id}|${e.payer_id}`));
    for (const e of de) {
      const twin = ke.find((k) => k.location_id === e.location_id && k.payer_id === e.payer_id);
      if (twin && (e.follow_ups?.length || e.history?.length || e.plans?.length)) await upsert('enrollments', withTrail(twin, e), 'ui', 'MERGE');
      if (!hasEnr.has(`${e.location_id}|${e.payer_id}`)) await upsert('enrollments', { ...e, provider_id: keep.provider_id }, 'ui', 'MERGE');
      await remove('enrollments', [drop.provider_id, e.location_id, e.payer_id], 'ui');
    }
    for (const l of await db.logins.where('provider_id').equals(drop.provider_id).toArray()) {
      await upsert('logins', { ...l, provider_id: keep.provider_id }, 'ui', 'MERGE');
    }
    for (const f of await db.doc_files.where('owner_id').equals(drop.provider_id).toArray()) {
      await upsert('doc_files', { ...f, owner_id: keep.provider_id }, 'ui', 'MERGE');
    }
    await remove('providers', drop.provider_id, 'ui');
    const ignored = ((await db.meta.get(DUP_IGNORED_KEY))?.value as string[] | undefined) ?? [];
    const pruned = ignored.filter((k) => !k.split('|').includes(drop.provider_id));
    if (pruned.length !== ignored.length) await db.meta.put({ key: DUP_IGNORED_KEY, value: pruned });
  });
}
