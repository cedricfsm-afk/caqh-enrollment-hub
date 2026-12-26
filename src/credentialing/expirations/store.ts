import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { todayIso } from '../../core/model/dates';
import { cdsList } from '../../core/model/credentials';
import type { DocItem, StateRegistration } from '../../core/model/types';
import { sourceOf, type ExpirationItem, type RenewalStatus } from './items';

/** Renewal status lives in `meta` (not on the three core tables): item id → status. */
export const RENEWAL_KEY = 'renewal_status';

export async function loadRenewals(): Promise<Record<string, RenewalStatus>> {
  return ((await db.meta.get(RENEWAL_KEY))?.value as Record<string, RenewalStatus> | undefined) ?? {};
}

export async function setRenewal(id: string, status: RenewalStatus): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = ((await db.meta.get(RENEWAL_KEY))?.value as Record<string, RenewalStatus> | undefined) ?? {};
    if (status === 'Not Started') delete cur[id];
    else cur[id] = status;
    await db.meta.put({ key: RENEWAL_KEY, value: cur });
  });
}

const setDoc = (docs: DocItem[], type: string, date: string | null): DocItem[] => {
  const d = docs.find((x) => x.doc_type === type) ?? { doc_type: type, file_present: true, expires_on: null, verified_at: null };
  return [...docs.filter((x) => x.doc_type !== type), { ...d, expires_on: date, verified_at: todayIso() }];
};

/**
 * Inline edit: writes the new date back to its source record through the audited repo,
 * so readiness pills recompute live. A changed date marks the renewal "Updated".
 */
export async function updateStoredDate(item: ExpirationItem, date: string): Promise<void> {
  const src = sourceOf(item);
  if (src.kind === 'location_doc') {
    const l = await db.locations.get(item.location_id!);
    if (!l) return;
    await upsert('locations', { ...l, documents: setDoc(l.documents, src.doc_type, date || null) }, 'ui');
  } else if (src.kind === 'location_field') {
    const l = await db.locations.get(item.location_id!);
    if (!l) return;
    await upsert('locations', { ...l, [src.field]: date }, 'ui');
  } else if (src.kind === 'contract') {
    const l = await db.locations.get(item.location_id!);
    const cur = l?.payer_setup?.[src.payer_id];
    if (!l || !cur) return;
    await upsert('locations', { ...l, payer_setup: { ...l.payer_setup, [src.payer_id]: { ...cur, renewal: date } } }, 'ui');
  } else if (src.kind === 'enrollment') {
    const e = await db.enrollments.get([item.provider_id!, src.location_id, src.payer_id]);
    if (!e) return;
    await upsert('enrollments', { ...e, recred_due: date }, 'ui');
  } else {
    const p = await db.providers.get(item.provider_id!);
    if (!p) return;
    const redate = (l: StateRegistration[], id: string) => l.map((r) => (r.id === id ? { ...r, exp_date: date } : r));
    const next = src.kind === 'provider_doc'
      ? { ...p, documents: setDoc(p.documents, src.doc_type, date || null) }
      : src.kind === 'provider_license'
        ? { ...p, licenses: (p.licenses ?? []).map((l) => (l.number === src.number ? { ...l, exp_date: date } : l)) }
      : src.kind === 'provider_dea' ? { ...p, dea_registrations: redate(p.dea_registrations ?? [], src.id) }
      : src.kind === 'privilege' ? { ...p, hospital_privileges: (p.hospital_privileges ?? []).map((h) => (h.id === src.id ? { ...h, reappointment_date: date } : h)) }
      : src.kind === 'provider_cds' ? { ...p, cds_registrations: redate(cdsList(p), src.id) }
      : { ...p, [src.field]: date, field_confidence: { ...p.field_confidence, [src.field]: 'confirmed' as const } };
    await upsert('providers', next, 'ui');
  }
  if (date && date !== item.stored_date && src.kind !== 'enrollment') await setRenewal(item.id, 'Updated');
}

/** Ticks a missing document as on file, verified today. Audited, so it can be reverted. */
export async function markDocOnFile(item: ExpirationItem): Promise<void> {
  const tick = (docs: DocItem[]): DocItem[] => {
    const d = docs.find((x) => x.doc_type === item.detail) ?? { doc_type: item.detail, expires_on: null };
    return [...docs.filter((x) => x.doc_type !== item.detail), { ...d, file_present: true, verified_at: todayIso() }];
  };
  if (item.location_id) {
    const l = await db.locations.get(item.location_id);
    if (!l) return;
    await upsert('locations', { ...l, documents: tick(l.documents) }, 'ui');
  } else {
    const p = await db.providers.get(item.provider_id!);
    if (!p) return;
    await upsert('providers', { ...p, documents: tick(p.documents) }, 'ui');
  }
  await setRenewal(item.id, 'Not Started'); // done: clear the chase status
}
