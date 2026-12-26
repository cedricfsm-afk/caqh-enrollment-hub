import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import type { Verification } from '../../core/model/types';
import { FRESH_DAYS } from './items';

/** Read-modify-write on the saved row, so two quick edits never undo each other. */
export async function patchChecks(providerId: string, fn: (list: Verification[]) => Verification[]): Promise<void> {
  await db.transaction('rw', db.providers, db.audit_log, async () => {
    const p = await db.providers.get(providerId);
    if (p) await upsert('providers', { ...p, verifications: fn(p.verifications ?? []) }, 'ui');
  });
}

/** How many days a check stays good, one number for every provider. */
export const FRESH_DAYS_KEY = 'verify_days';
export const loadFreshDays = async (): Promise<number> => ((await db.meta.get(FRESH_DAYS_KEY))?.value as number | undefined) ?? FRESH_DAYS;
export const saveFreshDays = async (n: number): Promise<void> => void (await db.meta.put({ key: FRESH_DAYS_KEY, value: n }));
