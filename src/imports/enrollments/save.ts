import { db } from '../../core/db/db';
import { logBatch, upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import { blankAssignment } from '../../core/model/factories';
import { planRows, willSave, type ExistingMode, type HubData, type PlanInput } from './plan';

export async function loadHubData(): Promise<HubData> {
  const [providers, locations, assignments, enrollments, payers] = await Promise.all([
    db.providers.toArray(), db.locations.toArray(), db.assignments.toArray(), db.enrollments.toArray(), db.payers.orderBy('sort_order').toArray(),
  ]);
  return { providers, locations, assignments, enrollments, payers };
}

export interface SaveResult { created: number; updated: number; assigned: number }

/** Text that changes whenever the outcome of a save would: compared with the preview just before saving. */
export const planStamp = (input: PlanInput, data: HubData, mode: ExistingMode): string =>
  JSON.stringify(planRows(input, data).filter((r) => willSave(r, mode)).map((r) => [r.row, r.kind, r.assigns, r.enrollment, r.changes]));

/**
 * Saves the previewed rows in one transaction: all of them, or none. Every write carries the same
 * batch_id, so the Audit Log can undo the import as one. Providers are never created.
 */
export async function saveImport(input: PlanInput, mode: ExistingMode, fileName: string, stamp: string): Promise<SaveResult> {
  return db.transaction('rw', [db.providers, db.locations, db.assignments, db.enrollments, db.payers, db.audit_log], async () => {
    const data = await loadHubData();
    if (planStamp(input, data, mode) !== stamp) throw new Error('Your data changed since this preview. Check the rows again, then import.');
    const rows = planRows(input, data).filter((r) => willSave(r, mode));
    const batchId = newId();
    const result: SaveResult = { created: 0, updated: 0, assigned: 0 };
    const at = new Set(data.assignments.map((a) => `${a.provider_id}|${a.location_id}`));
    const placed = new Set(data.assignments.map((a) => a.provider_id));
    for (const r of rows) {
      const e = r.enrollment!;
      const pair = `${e.provider_id}|${e.location_id}`;
      if (!at.has(pair)) {
        // As on the Locations card, a provider's first location is the primary one.
        await upsert('assignments', { ...blankAssignment(e.provider_id, e.location_id), is_primary_location: !placed.has(e.provider_id) }, 'import', undefined, batchId);
        at.add(pair);
        placed.add(e.provider_id);
        result.assigned++;
      }
      await upsert('enrollments', e, 'import', undefined, batchId);
      if (r.kind === 'New') result.created++; else result.updated++;
    }
    if (rows.length) {
      await logBatch('BULK_ENROLLMENT_IMPORT', batchId, `${rows.length} enrollment${rows.length === 1 ? '' : 's'} from ${fileName}`, 'import', [
        { field: 'enrollments added', before: null, after: result.created },
        { field: 'enrollments updated', before: null, after: result.updated },
        { field: 'locations assigned', before: null, after: result.assigned },
      ]);
    }
    return result;
  });
}
