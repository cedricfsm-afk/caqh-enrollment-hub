import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { PBKDF2_ITERATIONS } from '../../../src/core/crypto/kdf';
import {
  LockedError, changePasscode, getDataKey, isPasscodeSet, isUnlocked, lock, setupPasscode, unlock,
} from '../../../src/core/crypto/keyring';
import { decryptSsn, encryptSsn } from '../../../src/core/crypto/ssn-crypto';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
});

describe('keyring', () => {
  it('uses 250,000 PBKDF2 iterations', () => {
    expect(PBKDF2_ITERATIONS).toBe(250_000);
  });

  it('unlocks with the right passcode only', async () => {
    expect(await isPasscodeSet()).toBe(false);
    await setupPasscode('correct horse');
    expect(await isPasscodeSet()).toBe(true);
    lock();
    expect(await unlock('wrong passcode')).toBe(false);
    expect(isUnlocked()).toBe(false);
    expect(await unlock('correct horse')).toBe(true);
    expect(isUnlocked()).toBe(true);
  });

  it('round-trips an SSN', async () => {
    await setupPasscode('correct horse');
    const e = await encryptSsn('123456789');
    expect(JSON.stringify(e)).not.toContain('123456789');
    expect(await decryptSsn(e)).toBe('123456789');
  });

  it('keeps old ciphertext decryptable after a passcode change', async () => {
    await setupPasscode('correct horse');
    const e = await encryptSsn('123456789');
    expect(await changePasscode('nope nope', 'battery staple')).toBe(false);
    expect(await changePasscode('correct horse', 'battery staple')).toBe(true);
    lock();
    expect(await unlock('correct horse')).toBe(false);
    expect(await unlock('battery staple')).toBe(true);
    expect(await decryptSsn(e)).toBe('123456789');
  });

  it('getDataKey throws when locked', async () => {
    await setupPasscode('correct horse');
    lock();
    expect(() => getDataKey()).toThrow(LockedError);
    await expect(encryptSsn('123456789')).rejects.toThrow(LockedError);
  });
});
