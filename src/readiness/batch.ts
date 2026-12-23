import { db } from '../db/db';
import { todayIso } from '../model/dates';
import { isTerminated } from '../model/types';
import type { Snapshot } from '../export/roster';
import { loadSnapshot } from '../export/roster';
import { loadChecklistEdits, requiredDocs, type ChecklistEdits } from '../checklists/store';
import { duplicateFindings, findDuplicates, type DuplicatePair } from './duplicates';
import { evaluateReadiness } from './engine';
import { worst, type Readiness, type ReadinessStatus } from './types';

export const DUP_IGNORED_KEY = 'dup_ignored';

export interface ReadinessIndex {
  /** Key `provider_id|location_id|payer_id` → readiness, for every existing enrollment. */
  byEnrollment: Map<string, Readiness>;
  /** Worst status across a provider's enrollments at active facilities; absent when it has none. */
  byProvider: Map<string, ReadinessStatus>;
  duplicates: DuplicatePair[];
  ignored: Set<string>;
}

export const enrollmentKey = (pid: string, lid: string, payerId: string) => `${pid}|${lid}|${payerId}`;

export function indexReadiness(s: Snapshot, ignored: Set<string> = new Set(), today = todayIso(), checklists: ChecklistEdits = {}): ReadinessIndex {
  const duplicates = findDuplicates(s.providers);
  const prov = new Map(s.providers.map((p) => [p.provider_id, p]));
  const loc = new Map(s.locations.map((l) => [l.location_id, l]));
  const pay = new Map(s.payers.map((p) => [p.payer_id, p]));
  const dupCache = new Map<string, ReturnType<typeof duplicateFindings>>();
  const byEnrollment = new Map<string, Readiness>();
  const statuses = new Map<string, ReadinessStatus[]>();
  for (const e of s.enrollments) {
    const p = prov.get(e.provider_id), l = loc.get(e.location_id), y = pay.get(e.payer_id);
    if (!p || !l || !y) continue;
    if (!dupCache.has(p.provider_id)) dupCache.set(p.provider_id, duplicateFindings(p.provider_id, duplicates, ignored));
    const r = evaluateReadiness(p, l, y, { today, enrollment: e, extra: dupCache.get(p.provider_id), checklistDocs: requiredDocs(p, l.service_state, checklists) });
    byEnrollment.set(enrollmentKey(p.provider_id, l.location_id, y.payer_id), r);
    // A terminated facility's old enrollments don't hold the provider back.
    if (isTerminated(l)) continue;
    statuses.set(p.provider_id, [...(statuses.get(p.provider_id) ?? []), r.status]);
  }
  const byProvider = new Map<string, ReadinessStatus>();
  for (const [pid, list] of statuses) byProvider.set(pid, worst(list)!);
  return { byEnrollment, byProvider, duplicates, ignored };
}

export async function loadIgnored(): Promise<Set<string>> {
  return new Set(((await db.meta.get(DUP_IGNORED_KEY))?.value as string[] | undefined) ?? []);
}

export async function loadReadinessIndex(): Promise<ReadinessIndex> {
  const [s, ignored, checklists] = await Promise.all([loadSnapshot(), loadIgnored(), loadChecklistEdits()]);
  return indexReadiness(s, ignored, todayIso(), checklists);
}

/** "Not a duplicate" for a near pair. Exact pairs can't be ignored. */
export async function ignorePair(key: string): Promise<void> {
  const cur = await loadIgnored();
  cur.add(key);
  await db.meta.put({ key: DUP_IGNORED_KEY, value: [...cur].sort() });
}
