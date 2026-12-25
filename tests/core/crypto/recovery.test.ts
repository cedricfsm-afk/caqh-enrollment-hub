import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import {
  changePasscode, checkPasscode, isUnlocked, keyringId, lock, recoveryCode, recoveryInfo, resetWithCode, setRecoveryCode, setupPasscode, unlock,
} from '../../../src/core/crypto/keyring';
import { newRecoveryCode, normalizeCode } from '../../../src/core/crypto/recovery-code';
import { decryptSsn, encryptSsn } from '../../../src/core/crypto/ssn-crypto';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
});

describe('recovery code', () => {
  it('is 24 easy-to-read characters in groups of 4, new every time', () => {
    const a = newRecoveryCode();
    expect(a).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newRecoveryCode()).not.toBe(a);
  });

  it('reads a code typed loosely', () => {
    expect(normalizeCode(' abcd 0o1i-l ')).toBe('ABCD00111');
  });

  it('sets a new passcode and keeps everything readable', async () => {
    await setupPasscode('correct horse');
    const ssn = await encryptSsn('123456789');
    const code = newRecoveryCode();
    await setRecoveryCode(code);
    lock();
    expect(await resetWithCode(code.toLowerCase().replaceAll('-', ''), 'battery staple')).toBe(true);
    expect(await decryptSsn(ssn)).toBe('123456789');
    lock();
    expect(await unlock('correct horse')).toBe(false);
    expect(await unlock('battery staple')).toBe(true);
    lock();
    expect(await resetWithCode(code, 'third passcode')).toBe(true); // the code still works
  });

  it('a wrong code, or no code at all, changes nothing', async () => {
    await setupPasscode('correct horse');
    lock();
    expect(await recoveryInfo()).toBeNull();
    expect(await resetWithCode(newRecoveryCode(), 'battery staple')).toBe(false);
    await unlock('correct horse');
    await setRecoveryCode(newRecoveryCode());
    lock();
    expect(await resetWithCode(newRecoveryCode(), 'battery staple')).toBe(false);
    expect(isUnlocked()).toBe(false);
    expect(await unlock('correct horse')).toBe(true);
  });

  it('survives a passcode change; a new code replaces the old one', async () => {
    await setupPasscode('correct horse');
    const first = newRecoveryCode(), second = newRecoveryCode();
    await setRecoveryCode(first);
    await changePasscode('correct horse', 'battery staple');
    expect(await recoveryCode()).toBe(normalizeCode(first));
    await setRecoveryCode(second);
    lock();
    expect(await resetWithCode(first, 'third passcode')).toBe(false);
    expect(await resetWithCode(second, 'third passcode')).toBe(true);
  });

  it('is never stored readable, and changes the keyring id so a backup is due', async () => {
    await setupPasscode('correct horse');
    const before = await keyringId();
    const code = newRecoveryCode();
    await setRecoveryCode(code);
    expect(await keyringId()).not.toBe(before);
    const stored = JSON.stringify(await db.meta.toArray());
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(normalizeCode(code));
  });

  it('checks the passcode without changing the lock', async () => {
    await setupPasscode('correct horse');
    expect(await checkPasscode('nope nope')).toBe(false);
    expect(await checkPasscode('correct horse')).toBe(true);
    expect(isUnlocked()).toBe(true);
  });
});
