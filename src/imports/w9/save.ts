import { db } from '../../core/db/db';
import { saveLocationBatch } from '../facilities/save';
import type { Location } from '../../core/model/types';
import { planW9s, type W9Card } from './plan';

/** Changes whenever the outcome of a save would: compared with the check screen just before saving. */
export const w9Stamp = (cards: W9Card[], locations: Location[]): string => JSON.stringify(planW9s(cards, locations).map((p) => [p.saves, p.writes]));

export async function saveW9s(cards: W9Card[], stamp: string): Promise<{ ids: string[]; added: number; updated: number }> {
  return db.transaction('rw', db.locations, db.audit_log, async () => {
    const locations = await db.locations.toArray();
    if (w9Stamp(cards, locations) !== stamp) throw new Error('Your facilities changed since you opened these W-9s. Check them again, then save.');
    const writes = planW9s(cards, locations).flatMap((p) => p.writes);
    // Two W-9s for one facility: the last one already holds what the first one wrote.
    const last = new Map(writes.map((l) => [l.location_id, l]));
    const saving = [...writes.filter((l) => !l.location_id), ...[...last.values()].filter((l) => l.location_id)];
    const used = planW9s(cards, locations).flatMap((p, i) => (p.saves ? [cards[i].file] : []));
    return saveLocationBatch(saving, used.length === 1 ? `W-9 ${used[0]}` : `${used.length} W-9s`);
  });
}
