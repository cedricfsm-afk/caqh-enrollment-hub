import { db } from '../../core/db/db';
import { logBatch, upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import type { Location } from '../../core/model/types';
import { planLocations, type LocationInput } from './plan';

/** Changes whenever the outcome of a save would: compared with the preview just before saving. */
export const locationStamp = (input: LocationInput, locations: Location[]): string =>
  JSON.stringify(planLocations(input, locations).map((r) => [r.row, r.kind, r.saves, r.target?.location_id, r.location]));

/** Adds and fills the previewed locations in one transaction, under one batch_id. */
export async function saveLocations(input: LocationInput, fileName: string, stamp: string): Promise<{ ids: string[]; added: number; updated: number }> {
  return db.transaction('rw', db.locations, db.audit_log, async () => {
    const locations = await db.locations.toArray();
    if (locationStamp(input, locations) !== stamp) throw new Error('Your facilities changed since this preview. Check the rows again, then save them.');
    return saveLocationBatch(planLocations(input, locations).filter((r) => r.saves).map((r) => r.location!), fileName);
  });
}

/** Writes the records under one batch_id, which the Audit Log can undo. One without an id is new. Call it inside a transaction. */
export async function saveLocationBatch(saving: Location[], from: string): Promise<{ ids: string[]; added: number; updated: number }> {
  const batchId = newId();
  const ids: string[] = [];
  let added = 0;
  for (const l of saving) {
    if (!l.location_id) added++;
    const location_id = l.location_id || newId();
    ids.push(location_id);
    await upsert('locations', { ...l, location_id }, 'import', undefined, batchId);
  }
  const updated = ids.length - added;
  if (ids.length) {
    await logBatch('BULK_LOCATION_IMPORT', batchId, `${ids.length} location${ids.length === 1 ? '' : 's'} from ${from}`, 'import', [
      ...(added ? [{ field: 'locations added', before: null, after: added }] : []),
      ...(updated ? [{ field: 'locations updated', before: null, after: updated }] : []),
    ]);
  }
  return { ids, added, updated };
}
