import type { EncryptedValue } from '../model/types';
import { fromB64, randomBytes, toB64 } from './b64';
import { IV_BYTES } from './kdf';
import { getDataKey } from './keyring';

export async function encryptSsn(ssn9: string, key: CryptoKey = getDataKey()): Promise<EncryptedValue> {
  const iv = randomBytes(IV_BYTES);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(ssn9));
  return { iv: toB64(iv), ct: toB64(ct) };
}

export async function decryptSsn(e: EncryptedValue, key: CryptoKey = getDataKey()): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.iv) }, key, fromB64(e.ct));
  return new TextDecoder().decode(pt);
}
