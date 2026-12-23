export const PBKDF2_ITERATIONS = 250_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

/** PBKDF2-SHA-256 → AES-GCM-256 key. Extractable only for a backup's file key, which gets a second lock. */
export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, extractable = false): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
  );
}
