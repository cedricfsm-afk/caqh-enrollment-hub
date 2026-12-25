import { db } from '../../core/db/db';
import { logBatch, upsert, type Source } from '../../core/db/repo';
import { blankAssignment } from '../../core/model/factories';
import { newId } from '../../core/model/id';
import type { Location, Provider } from '../../core/model/types';
import { planProviders, type ProviderInput } from './plan';

/** Writes one provider and their locations; the first location is the primary one. Call inside a transaction. */
export async function addProvider(p: Provider, locationIds: string[], source: Source, batchId?: string): Promise<void> {
  await upsert('providers', p, source, undefined, batchId);
  for (const [i, id] of locationIds.entries()) {
    await upsert('assignments', { ...blankAssignment(p.provider_id, id), is_primary_location: i === 0 }, source, undefined, batchId);
  }
}

/** Changes whenever the outcome of a save would: compared with the preview just before saving. */
export const providerStamp = (input: ProviderInput, providers: Provider[], locations: Location[]): string =>
  JSON.stringify(planProviders(input, providers, locations).map((r) => [r.row, r.kind, r.saves, r.provider, r.locations.map((l) => l.location_id)]));

/** Adds the previewed providers in one transaction, under one batch_id. Existing providers are never touched. */
export async function saveProviders(input: ProviderInput, fileName: string, stamp: string): Promise<{ ids: string[]; placed: number }> {
  return db.transaction('rw', db.providers, db.locations, db.assignments, db.audit_log, async () => {
    const [providers, locations] = [await db.providers.toArray(), await db.locations.toArray()];
    if (providerStamp(input, providers, locations) !== stamp) throw new Error('Your data changed since this preview. Check the rows again, then add them.');
    const adding = planProviders(input, providers, locations).filter((r) => r.saves);
    const batchId = newId();
    const ids: string[] = [];
    for (const r of adding) {
      const provider_id = newId();
      ids.push(provider_id);
      await addProvider({ ...r.provider!, provider_id }, r.locations.map((l) => l.location_id), 'import', batchId);
    }
    if (ids.length) {
      await logBatch('BULK_PROVIDER_IMPORT', batchId, `${ids.length} provider${ids.length === 1 ? '' : 's'} from ${fileName}`, 'import',
        [{ field: 'providers added', before: null, after: ids.length }]);
    }
    return { ids, placed: adding.filter((r) => r.locations.length).length };
  });
}
