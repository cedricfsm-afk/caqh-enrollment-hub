import { db } from '../db/db';
import { fromB64, randomBytes, toB64 } from './b64';
import { IV_BYTES, SALT_BYTES, deriveKey } from './kdf';

export class LockedError extends Error {
  constructor() {
    super('The app is locked. Enter your passcode to continue.');
    this.name = 'LockedError';
  }
}

interface StoredKeyring { salt: string; iv: string; wrapped: string }

let dataKey: CryptoKey | null = null;
/**
 * The passcode of this unlocked session, kept in memory only so Export Backup can reuse it.
 * Never written to IndexedDB, localStorage or anywhere else; cleared on lock.
 */
let sessionPass: string | null = null;
const listeners = new Set<(unlocked: boolean) => void>();
const notify = () => listeners.forEach((l) => l(dataKey !== null));

export const onLockChange = (fn: (unlocked: boolean) => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

async function readKeyring(): Promise<StoredKeyring | undefined> {
  return (await db.meta.get('keyring'))?.value as StoredKeyring | undefined;
}

async function wrapAndStore(key: CryptoKey, passcode: string) {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const kek = await deriveKey(passcode, salt);
  const wrapped = await crypto.subtle.wrapKey('raw', key, kek, { name: 'AES-GCM', iv });
  await db.meta.put({ key: 'keyring', value: { salt: toB64(salt), iv: toB64(iv), wrapped: toB64(wrapped) } });
}

export const isPasscodeSet = async (): Promise<boolean> => (await readKeyring()) !== undefined;
/** Changes whenever the passcode does. The salt is not secret. */
export const keyringId = async (): Promise<string> => (await readKeyring())?.salt ?? '';
export const isUnlocked = (): boolean => dataKey !== null;

export async function setupPasscode(passcode: string): Promise<void> {
  if (await isPasscodeSet()) throw new Error('A passcode is already set.');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  await wrapAndStore(key, passcode);
  dataKey = key;
  sessionPass = passcode;
  notify();
}

async function tryUnwrap(passcode: string): Promise<CryptoKey | null> {
  const k = await readKeyring();
  if (!k) return null;
  try {
    const kek = await deriveKey(passcode, fromB64(k.salt));
    return await crypto.subtle.unwrapKey(
      'raw', fromB64(k.wrapped), kek, { name: 'AES-GCM', iv: fromB64(k.iv) },
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

export async function unlock(passcode: string): Promise<boolean> {
  const key = await tryUnwrap(passcode);
  if (!key) return false;
  dataKey = key;
  sessionPass = passcode;
  notify();
  return true;
}

export function lock(): void {
  dataKey = null;
  sessionPass = null;
  notify();
}

/** True while unlocked with a passcode typed in this session. */
export const hasSessionPasscode = (): boolean => dataKey !== null && sessionPass !== null;
/** The session passcode (memory only), or null when locked. */
export const sessionPasscode = (): string | null => (dataKey ? sessionPass : null);

export async function changePasscode(oldPasscode: string, next: string): Promise<boolean> {
  const key = await tryUnwrap(oldPasscode);
  if (!key) return false;
  await wrapAndStore(key, next);
  dataKey = key;
  sessionPass = next;
  notify();
  return true;
}

export function getDataKey(): CryptoKey {
  if (!dataKey) throw new LockedError();
  return dataKey;
}
