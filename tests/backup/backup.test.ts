import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { seedPayers } from '../../src/db/payers';
import { lock, setupPasscode } from '../../src/crypto/keyring';
import { decryptSsn } from '../../src/crypto/ssn-crypto';
import { loadSampleData } from '../../src/sample/sample-data';
import { loadRenewals, setRenewal } from '../../src/expirations/store';
import { backupFileName, exportBackup, restoreBackup } from '../../src/backup/backup';

const SAMPLE_SSNS = ['900112222', '900334444', '900556666'];

async function fresh(passcode: string) {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode(passcode);
}

async function counts() {
  return {
    providers: await db.providers.count(), locations: await db.locations.count(),
    assignments: await db.assignments.count(), enrollments: await db.enrollments.count(),
    payers: await db.payers.count(),
  };
}

beforeEach(async () => {
  await fresh('first passcode');
  await seedPayers();
  await loadSampleData();
});

describe('encrypted backup', () => {
  it('names files caqh-roster-backup-YYYY-MM-DD.enc.json', () => {
    expect(backupFileName(new Date(2026, 11, 18))).toBe('caqh-roster-backup-2026-12-18.enc.json');
  });

  it('writes the v1 envelope with no plaintext SSNs', async () => {
    const text = await (await exportBackup('backup phrase')).text();
    const env = JSON.parse(text);
    expect(Object.keys(env).sort()).toEqual(['ciphertext', 'encrypted', 'iv', 'salt', 'version']);
    expect(env).toMatchObject({ version: 1, encrypted: true });
    for (const s of SAMPLE_SSNS) expect(text).not.toContain(s);
    expect(text).not.toContain('SAMPLE');
  });

  it('round-trips into a fresh DB with a different passcode', async () => {
    const before = await counts();
    const blob = await exportBackup('backup phrase');
    await fresh('second passcode');
    const r = await restoreBackup(blob, 'backup phrase');
    expect(r.ok).toBe(true);
    expect(await counts()).toEqual(before);
    const ssns = await Promise.all((await db.providers.toArray()).map((p) => decryptSsn(p.ssn_encrypted!)));
    expect(ssns.sort()).toEqual(SAMPLE_SSNS);
    expect(await db.meta.get('keyring')).toBeTruthy();
  });

  it('carries renewal statuses but never the keyring', async () => {
    await setRenewal('sample-prov-2|primary_license_exp', 'Requested');
    const blob = await exportBackup('backup phrase');
    await fresh('second passcode');
    await setRenewal('stale|x', 'Received');
    const keyring = await db.meta.toArray();
    expect((await restoreBackup(blob, 'backup phrase')).ok).toBe(true);
    expect(await loadRenewals()).toEqual({ 'sample-prov-2|primary_license_exp': 'Requested' });
    for (const row of keyring.filter((r) => r.key !== 'renewal_status')) expect(await db.meta.get(row.key)).toEqual(row);
  });

  it('wrong passphrase leaves existing data untouched', async () => {
    const blob = await exportBackup('backup phrase');
    const before = await counts();
    await db.providers.delete('sample-prov-3');
    expect(await restoreBackup(blob, 'not it')).toEqual({ ok: false, error: 'wrong_passphrase' });
    expect(await counts()).toEqual({ ...before, providers: before.providers - 1 });
  });

  it('a truncated file is corrupt and leaves data untouched', async () => {
    const text = await (await exportBackup('backup phrase')).text();
    const before = await counts();
    const r = await restoreBackup(new Blob([text.slice(0, text.length / 2)]), 'backup phrase');
    expect(r).toEqual({ ok: false, error: 'corrupt' });
    expect(await counts()).toEqual(before);
  });

  it('an unknown version is refused', async () => {
    const env = JSON.parse(await (await exportBackup('backup phrase')).text());
    const r = await restoreBackup(new Blob([JSON.stringify({ ...env, version: 2 })]), 'backup phrase');
    expect(r).toEqual({ ok: false, error: 'unsupported_version' });
  });
});

describe('restore robustness', () => {
  it('a decryptable but malformed payload is corrupt and leaves data untouched', async () => {
    const { deriveKey } = await import('../../src/crypto/kdf');
    const { toB64 } = await import('../../src/crypto/b64');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey('backup phrase', salt);
    const bad = { providers: [{ legal_last_name: 'no key', ssn_plain: '' }], locations: [], assignments: [], enrollments: [], payers: [], audit_log: [] };
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(bad)));
    const file = new Blob([JSON.stringify({ version: 1, encrypted: true, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(ct) })]);
    const before = await counts();
    expect(await restoreBackup(file, 'backup phrase')).toEqual({ ok: false, error: 'corrupt' });
    expect(await counts()).toEqual(before);
  });
});
describe('backup: PDF templates (Phase 5)', () => {
  it('round-trips saved templates', async () => {
    const { saveTemplate } = await import('../../src/pdfform/store');
    const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    await saveTemplate({ name: 'Form A', file_name: 'a.pdf', pdf_bytes: bytes, mapping: { NPI: 'provider.individual_npi' } });
    const blob = await exportBackup('backup phrase');
    await fresh('second passcode');
    expect((await restoreBackup(blob, 'backup phrase')).ok).toBe(true);
    const [t] = await db.pdf_templates.toArray();
    expect(t.name).toBe('Form A');
    expect(new Uint8Array(t.pdf_bytes)).toEqual(bytes);
    expect(t.mapping).toEqual({ NPI: 'provider.individual_npi' });
  });
});
