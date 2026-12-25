import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/core/db/db';
import { exportBackup, readBackup, restoreBackup } from '../../src/backup/backup';
import { changePasscode, lock, resetWithCode, setRecoveryCode, setupPasscode } from '../../src/core/crypto/keyring';
import { newRecoveryCode } from '../../src/core/crypto/recovery-code';
import { blankDraft, openSecret, saveLogin } from '../../src/credentialing/logins/store';
import { loadSampleData } from '../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('first passcode');
  await loadSampleData();
});

describe('backups and the recovery code', () => {
  it('opens with the passcode or the code, also in another browser', async () => {
    const code = newRecoveryCode();
    await setRecoveryCode(code);
    const file = await exportBackup('first passcode');
    expect(await file.text()).not.toContain(code);
    lock();
    await db.delete();
    await db.open();
    for (const key of ['first passcode', code, code.toLowerCase().replaceAll('-', ' ')]) {
      const r = await readBackup(file, key);
      expect(r.ok && r.payload.providers.length).toBeGreaterThan(0);
    }
    expect(await readBackup(file, newRecoveryCode())).toEqual({ ok: false, error: 'wrong_passphrase' });
  });

  it('a file made without a code still opens with its passcode only', async () => {
    const file = await exportBackup('first passcode');
    expect(JSON.parse(await file.text())).not.toHaveProperty('recovery');
    expect((await readBackup(file, 'first passcode')).ok).toBe(true);
    expect((await readBackup(file, newRecoveryCode())).ok).toBe(false);
  });

  it('saved website logins stay readable after a reset, a passcode change and a restore with the code', async () => {
    const code = newRecoveryCode();
    await setRecoveryCode(code);
    await saveLogin({ ...blankDraft(), site: 'Test', password: 'fake-site-pw' }, undefined, 'ui', 'login-x');
    const password = async () => (await openSecret((await db.logins.get('login-x'))!))?.password;
    lock();
    await resetWithCode(code, 'second passcode');
    expect(await password()).toBe('fake-site-pw');
    await changePasscode('second passcode', 'third passcode');
    expect(await password()).toBe('fake-site-pw');
    const file = await exportBackup('third passcode');
    lock();
    await db.delete();
    await db.open();
    await setupPasscode('another browser');
    expect((await restoreBackup(file, code)).ok).toBe(true);
    expect(await password()).toBe('fake-site-pw');
  });
});
