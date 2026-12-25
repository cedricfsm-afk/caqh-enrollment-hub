import { beforeEach, describe, expect, it } from 'vitest';
import { auditCsv, revertEntry } from '../../../src/credentialing/audit/audit';
import { applyRestore, buildPayload, exportBackup, restoreBackup } from '../../../src/backup/backup';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { deleteProvider, upsert } from '../../../src/core/db/repo';
import { cleanUrl } from '../../../src/screens/logins/sites';
import { blankDraft, deleteLogin, openSecret, openWho, saveLogin } from '../../../src/credentialing/logins/store';
import { blankProvider } from '../../../src/core/model/factories';
import { mergeProviders } from '../../../src/credentialing/readiness/merge';

const HIDDEN = ['sample.user', 'Sample-Pass-1!', 'SAMPLE Biscuit', '555-0199'];
const draft = { ...blankDraft('p'), site: 'CAQH', username: 'sample.user', password: 'Sample-Pass-1!', notes: 'Pet: SAMPLE Biscuit', code_to: '555-0199' };
const fresh = async (pass: string) => { lock(); await db.delete(); await db.open(); await setupPasscode(pass); };
const one = async () => (await db.logins.toArray())[0];
const lastLog = async (action: string, type = 'logins') => (await db.audit_log.orderBy('timestamp').reverse().toArray()).find((e) => e.action_type === action && e.entity_type === type)!;
const expectHidden = (text: string) => HIDDEN.forEach((h) => expect(text).not.toContain(h));

beforeEach(async () => {
  await fresh('first passcode');
  await upsert('providers', { ...blankProvider('p'), legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Ana' }, 'ui');
  await saveLogin(draft, undefined, 'ui', 'l1');
});

describe('saved logins', () => {
  it('keeps username, password, code contact and notes encrypted in the browser and out of the log', async () => {
    expectHidden(JSON.stringify(await db.logins.toArray()));
    await saveLogin({ ...draft, password: 'Sample-Pass-2!', username: 'sample.other' }, await one());
    const log = await db.audit_log.toArray();
    expectHidden(JSON.stringify(log) + auditCsv(log));
    expect(auditCsv(log)).not.toMatch(/Sample-Pass-2|sample\.other/);
    const update = await lastLog('UPDATE');
    expect(update.entity_label).toBe('CAQH, SAMPLE-Rivera, Ana');
    expect(update.changes.map((c) => c.field)).toEqual(['username or code contact', 'password or notes']);
    expect(JSON.stringify(update)).not.toContain('"ct"');
    expect(await openWho(await one())).toEqual({ username: 'sample.other', code_to: '555-0199' });
    expect((await openSecret(await one()))!.password).toBe('Sample-Pass-2!');
  });

  it('cannot be opened while locked', async () => {
    const l = await one();
    lock();
    await expect(openSecret(l)).rejects.toThrow('locked');
  });

  it('logs nothing when nothing changed, and moves the saved date only with the password', async () => {
    await db.logins.update('l1', { password_set_on: '2026-01-02' });
    const n = await db.audit_log.count();
    await saveLogin(draft, await one());
    expect(await db.audit_log.count()).toBe(n);
    await saveLogin({ ...draft, notes: 'New note' }, await one());
    expect((await one()).password_set_on).toBe('2026-01-02');
    await saveLogin({ ...draft, password: 'x' }, await one());
    expect((await one()).password_set_on).not.toBe('2026-01-02');
  });

  it('undoing an edit keeps the current password and says so; undoing a delete brings it back', async () => {
    await saveLogin({ ...draft, site: 'CAQH old', password: 'Sample-Pass-2!' }, await one());
    expect(await revertEntry((await lastLog('UPDATE')).log_id)).toMatchObject({ ok: true, loginKept: true });
    expect((await one()).site).toBe('CAQH');
    expect((await openSecret(await one()))!.password).toBe('Sample-Pass-2!');
    await deleteLogin('l1');
    expect(await db.logins.count()).toBe(0);
    await revertEntry((await lastLog('DELETE')).log_id);
    expect((await openSecret(await one()))!.password).toBe('Sample-Pass-2!');
  });

  it('goes with its provider on delete, on undo, and on merge', async () => {
    await deleteProvider('p');
    expect(await db.logins.count()).toBe(0);
    await revertEntry((await lastLog('DELETE', 'providers')).log_id);
    expect((await openSecret(await one()))!.password).toBe('Sample-Pass-1!');
    const keep = { ...blankProvider('k'), legal_last_name: 'SAMPLE-Rivera' };
    await upsert('providers', keep, 'ui');
    await mergeProviders(keep, (await db.providers.get('p'))!, {});
    expect(await one()).toMatchObject({ provider_id: 'k', site: 'CAQH' });
    expect((await openSecret(await one()))!.password).toBe('Sample-Pass-1!');
  });

  it('round-trips in a backup under another passcode; an older backup leaves logins alone', async () => {
    const blob = await exportBackup('backup phrase');
    expectHidden(await blob.text());
    await fresh('second passcode');
    expect((await restoreBackup(blob, 'backup phrase')).ok).toBe(true);
    expect(await openWho(await one())).toEqual({ username: 'sample.user', code_to: '555-0199' });
    expect(await openSecret(await one())).toEqual({ password: 'Sample-Pass-1!', notes: 'Pet: SAMPLE Biscuit' });
    expect(await one()).not.toHaveProperty('secret_plain');
    const { logins: _none, ...older } = await buildPayload();
    expect((await applyRestore(older, 'replace')).ok).toBe(true);
    expect(await db.logins.count()).toBe(1);
  });

  it('one login from another computer does not stop the backup', async () => {
    await db.logins.update('l1', { secret_encrypted: { iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' } });
    expect(await openSecret(await one())).toBeNull();
    expect((await buildPayload()).logins![0]).toMatchObject({ secret_plain: '', who_plain: expect.stringContaining('sample.user') });
  });

  it('only opens web links', () => {
    expect(cleanUrl('proview.caqh.org/Login')).toBe('https://proview.caqh.org/Login');
    expect(cleanUrl('portal.example.com:8443/x')).toBe('https://portal.example.com:8443/x');
    for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'not a link', 'https://user@evil.example']) expect(cleanUrl(bad)).toBe('');
  });
});
