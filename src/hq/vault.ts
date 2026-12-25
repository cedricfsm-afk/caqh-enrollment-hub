import { fromB64, randomBytes, toB64 } from '../core/crypto/b64';
import { IV_BYTES } from '../core/crypto/kdf';
import { LockedError, unwrapWith, wrapWith, type WrappedKey } from '../core/crypto/keyring';
import { normalizeCode } from '../core/crypto/recovery-code';
import { newIdentity, type Identity } from '../team/status-file';
import { hq, type SealedRow } from './db';

/** HQ's passcode is its own. The open key lives in memory only and is dropped on lock. */
let dataKey: CryptoKey | null = null;
const listeners = new Set<() => void>();
export const onHqLockChange = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export function openHq(key: CryptoKey | null): void {
  dataKey = key;
  listeners.forEach((l) => l());
}
export const lockHq = (): void => openHq(null);
export const isHqOpen = (): boolean => dataKey !== null;

const wrapped = async (key: 'keyring' | 'recovery') => (await hq.meta.get(key))?.value as WrappedKey | undefined;
export const isHqSetUp = async (): Promise<boolean> => (await wrapped('keyring')) !== undefined;

export async function seal(id: string, value: unknown, key = dataKey): Promise<SealedRow> {
  if (!key) throw new LockedError();
  const iv = randomBytes(IV_BYTES);
  return { id, iv: toB64(iv), ct: toB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)))) };
}
export async function unseal<T>(row: SealedRow, key = dataKey): Promise<T> {
  if (!key) throw new LockedError();
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(row.iv) }, key, fromB64(row.ct)))) as T;
}

/** First run. Everything is written at once, so a closed tab can't leave half an HQ. */
export async function setUpHq(passcode: string, recoveryCode: string): Promise<void> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const rows = [
    { key: 'keyring', value: await wrapWith(key, passcode) },
    { key: 'recovery', value: await wrapWith(key, normalizeCode(recoveryCode)) },
    { key: 'identity', value: await seal('identity', await newIdentity(), key) },
  ];
  await hq.meta.bulkAdd(rows); // add, not put: never writes over an HQ made in another tab
  openHq(key);
}

export async function unlockHq(passcode: string): Promise<boolean> {
  const key = await unwrapWith(await wrapped('keyring'), passcode);
  if (key) openHq(key);
  return key !== null;
}

async function rekey(key: CryptoKey | null, next: string): Promise<boolean> {
  if (!key) return false;
  await hq.meta.put({ key: 'keyring', value: await wrapWith(key, next) });
  openHq(key);
  return true;
}
export const changeHqPasscode = async (old: string, next: string) => rekey(await unwrapWith(await wrapped('keyring'), old), next);
export const resetHqWithCode = async (code: string, next: string) => rekey(await unwrapWith(await wrapped('recovery'), normalizeCode(code)), next);

export async function identity(): Promise<Identity> {
  const row = (await hq.meta.get('identity'))?.value as SealedRow | undefined;
  if (!row) throw new LockedError();
  return unseal<Identity>(row);
}

export async function eraseHq(): Promise<void> {
  dataKey = null;
  await hq.delete();
}
