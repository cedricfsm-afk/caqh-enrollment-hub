import { normalizeCode } from '../core/crypto/recovery-code';
import { unwrapWith, type WrappedKey } from '../core/crypto/keyring';
import { todayIso } from '../core/model/dates';
import { hq, type SealedRow } from './db';
import { lockHq, openHq, unseal } from './vault';

/** HQ's encrypted rows as they are, with the locked key. Opens with the passcode or recovery code of the day it was made. */
export interface HqBackup {
  format: 'providerkeep-hq-backup'; v: 1; exported_at: string;
  keyring: WrappedKey; recovery: WrappedKey; identity: SealedRow; members: SealedRow[]; customers: SealedRow[];
}
export const LAST_BACKUP = 'last_backup';
export const hqBackupName = (today = todayIso()): string => `providerkeep-hq-backup-${today}.json`;

export async function makeHqBackup(): Promise<string> {
  const b = await hq.transaction('r', hq.meta, hq.members, hq.customers, async () => ({
    format: 'providerkeep-hq-backup', v: 1, exported_at: new Date().toISOString(),
    keyring: (await hq.meta.get('keyring'))?.value, recovery: (await hq.meta.get('recovery'))?.value, identity: (await hq.meta.get('identity'))?.value,
    members: await hq.members.toArray(), customers: await hq.customers.toArray(),
  }));
  return JSON.stringify(b);
}

const isRow = (r: unknown): r is SealedRow => ['id', 'iv', 'ct'].every((k) => typeof (r as Record<string, unknown> | null)?.[k] === 'string');
const isKey = (r: unknown): r is WrappedKey => ['salt', 'iv', 'wrapped'].every((k) => typeof (r as Record<string, unknown> | null)?.[k] === 'string');

/** Null when the text is not an HQ backup this version can read. */
export function readHqBackup(text: string): HqBackup | null {
  try {
    const b = JSON.parse(text) as HqBackup;
    const ok = b?.format === 'providerkeep-hq-backup' && b.v === 1 && isKey(b.keyring) && isKey(b.recovery) && isRow(b.identity)
      && Array.isArray(b.members) && b.members.every(isRow) && Array.isArray(b.customers) && b.customers.every(isRow);
    return ok ? b : null;
  } catch {
    return null;
  }
}

/**
 * Replaces everything in HQ. Every record is opened first, so a wrong secret or a damaged file changes nothing.
 * With the passcode, HQ is open afterwards. With the recovery code it is locked, and "Forgot passcode?" sets a new one.
 */
export async function restoreHqBackup(b: HqBackup, secret: string): Promise<'open' | 'locked' | 'wrong' | 'damaged'> {
  const byPass = await unwrapWith(b.keyring, secret);
  const key = byPass ?? (await unwrapWith(b.recovery, normalizeCode(secret)));
  if (!key) return 'wrong';
  try {
    await Promise.all([b.identity, ...b.members, ...b.customers].map((r) => unseal(r, key)));
  } catch {
    return 'damaged';
  }
  await hq.transaction('rw', hq.meta, hq.members, hq.customers, async () => {
    await Promise.all([hq.meta.clear(), hq.members.clear(), hq.customers.clear()]);
    await hq.meta.bulkPut([{ key: 'keyring', value: b.keyring }, { key: 'recovery', value: b.recovery }, { key: 'identity', value: b.identity }, { key: LAST_BACKUP, value: b.exported_at }]);
    await hq.members.bulkPut(b.members);
    await hq.customers.bulkPut(b.customers);
  });
  if (byPass) openHq(key);
  else lockHq();
  return byPass ? 'open' : 'locked';
}
