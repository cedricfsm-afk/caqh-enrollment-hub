import { db } from '../db/db';
import { fromB64, randomBytes, toB64 } from './b64';
import { IV_BYTES, SALT_BYTES, deriveKey } from './kdf';
import { normalizeCode } from './recovery-code';
import { LockedError, setRowKey } from './row-crypto';

export { LockedError };

/** An AES key locked by a passphrase or recovery code. */
export interface WrappedKey { salt: string; iv: string; wrapped: string }
/** The data key locked by the recovery code. The code itself is kept encrypted under the data key, so backups can use it too. */
interface StoredRecovery extends WrappedKey { code: { iv: string; ct: string }; created_at: string }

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

const readKeyring = async () => (await db.meta.get('keyring'))?.value as WrappedKey | undefined;
const readRecovery = async () => (await db.meta.get('recovery'))?.value as StoredRecovery | undefined;

export async function wrapWith(key: CryptoKey, secret: string): Promise<WrappedKey> {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const kek = await deriveKey(secret, salt);
  return { salt: toB64(salt), iv: toB64(iv), wrapped: toB64(await crypto.subtle.wrapKey('raw', key, kek, { name: 'AES-GCM', iv })) };
}

/** Null when the secret is wrong. */
export async function unwrapWith(k: WrappedKey | undefined, secret: string): Promise<CryptoKey | null> {
  if (!k) return null;
  try {
    const kek = await deriveKey(secret, fromB64(k.salt));
    return await crypto.subtle.unwrapKey(
      'raw', fromB64(k.wrapped), kek, { name: 'AES-GCM', iv: fromB64(k.iv) },
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

async function wrapAndStore(key: CryptoKey, passcode: string) {
  await db.meta.put({ key: 'keyring', value: await wrapWith(key, passcode) });
}

export const isPasscodeSet = async (): Promise<boolean> => (await readKeyring()) !== undefined;
/** Changes whenever the passcode or recovery code does. The salts are not secret. */
export const keyringId = async (): Promise<string> => {
  const recovery = await readRecovery();
  return ((await readKeyring())?.salt ?? '') + (recovery ? `+${recovery.salt}` : '');
};
export const isUnlocked = (): boolean => dataKey !== null;

export async function setupPasscode(passcode: string): Promise<void> {
  if (await isPasscodeSet()) throw new Error('A passcode is already set.');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  await wrapAndStore(key, passcode);
  await open(key, passcode);
}

const tryUnwrap = async (passcode: string) => unwrapWith(await readKeyring(), passcode);

async function open(key: CryptoKey, passcode: string) {
  setRowKey(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
  dataKey = key;
  sessionPass = passcode;
  notify();
}

export async function unlock(passcode: string): Promise<boolean> {
  const key = await tryUnwrap(passcode);
  if (!key) return false;
  await open(key, passcode);
  return true;
}

export function lock(): void {
  setRowKey(null);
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
  await open(key, next);
  return true;
}

export const checkPasscode = async (passcode: string): Promise<boolean> => (await tryUnwrap(passcode)) !== null;

/** Makes this the one code that opens the app. An earlier code stops working here. */
export async function setRecoveryCode(code: string): Promise<void> {
  const key = getDataKey();
  const clean = normalizeCode(code);
  const iv = randomBytes(IV_BYTES);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(clean));
  const value: StoredRecovery = { ...(await wrapWith(key, clean)), code: { iv: toB64(iv), ct: toB64(ct) }, created_at: new Date().toISOString() };
  await db.meta.put({ key: 'recovery', value });
}

/** When the code was made, or null when there is none. Works while locked. */
export async function recoveryInfo(): Promise<{ created_at: string } | null> {
  const r = await readRecovery();
  return r ? { created_at: r.created_at } : null;
}

/** The code, for locking a backup with it. Needs the app unlocked. */
export async function recoveryCode(): Promise<string | null> {
  const r = await readRecovery();
  if (!r) return null;
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(r.code.iv) }, getDataKey(), fromB64(r.code.ct)));
}

/** Forgot passcode: the recovery code opens the data key, which then gets a new passcode. */
export async function resetWithCode(code: string, next: string): Promise<boolean> {
  const key = await unwrapWith(await readRecovery(), normalizeCode(code));
  if (!key) return false;
  await wrapAndStore(key, next);
  await open(key, next);
  return true;
}

export function getDataKey(): CryptoKey {
  if (!dataKey) throw new LockedError();
  return dataKey;
}

// Another tab erased everything. This tab's key must not write rows into the new, empty database.
db.on('versionchange', (e) => { if (e.newVersion === null) lock(); });
