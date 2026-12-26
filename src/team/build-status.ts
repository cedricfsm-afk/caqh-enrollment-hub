import { loadChecklistEdits } from '../credentialing/checklists/store';
import { db } from '../core/db/db';
import { isOpen } from '../credentialing/enrollments/lifecycle';
import { collectExpirations, collectMissingDocs, type ExpirationItem } from '../credentialing/expirations/items';
import { loadRenewals } from '../credentialing/expirations/store';
import { isoDate } from '../core/model/dates';
import { isTerminated } from '../core/model/types';
import { loadReadinessIndex } from '../credentialing/readiness/batch';
import { todayTasks, type TodayInput } from '../credentialing/tasks/items';
import type { StatusPayload } from './status-file';

/**
 * What HQ gets. Built field by field on purpose: a new field on a provider can't leak into the file.
 * `where` is a clinic only on payer work. On a credential it holds the license or DEA number, so it is left out.
 */
export function buildStatus(s: TodayInput & { missing: ExpirationItem[] }, member_id: string, now = new Date()): StatusPayload {
  const as_of = isoDate(now);
  const active = new Set(s.providers.filter((p) => !isTerminated(p)).map((p) => p.provider_id));
  const closed = new Set(s.locations.filter(isTerminated).map((l) => l.location_id));
  const missing = new Map<string, { who: string; docs: string[] }>();
  for (const m of s.missing) {
    const key = m.provider_id ?? `loc:${m.location_id}`;
    const row = missing.get(key) ?? { who: m.owner, docs: [] };
    row.docs.push(m.detail);
    missing.set(key, row);
  }
  return {
    v: 1, member_id, made_at: now.toISOString(), as_of,
    providers: active.size,
    with_payer: s.enrollments.filter((e) => active.has(e.provider_id) && (!closed.has(e.location_id) || e.enrollment_action === 'Termination') && isOpen(e)).length,
    tasks: todayTasks(s, as_of).map((t) => ({
      type: t.type, due: t.due, when: t.when, who: t.who, what: t.what, where: t.payer_id ? t.where : '', why: t.why, waiting: t.waiting,
    })),
    missing: [...missing.values()].sort((a, b) => a.who.localeCompare(b.who)),
  };
}

/** This browser's own work, read from the app's database. */
export async function loadStatus(member_id: string): Promise<StatusPayload> {
  const now = new Date();
  const [assignments, providers, locations, enrollments, payers, renewals, readiness, checklists] = await Promise.all([
    db.assignments.toArray(), db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray(), db.payers.toArray(), loadRenewals(), loadReadinessIndex(), loadChecklistEdits(),
  ]);
  return buildStatus({
    providers, locations, enrollments, payers, renewals, assignments,
    expirations: collectExpirations(providers, locations, enrollments, isoDate(now), payers),
    missing: collectMissingDocs(providers, locations, enrollments, readiness, checklists),
  }, member_id, now);
}
