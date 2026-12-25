import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/core/db/db';
import { seedPayers } from '../../src/core/db/payers';
import { lock, setupPasscode } from '../../src/core/crypto/keyring';
import { decryptSsn } from '../../src/core/crypto/ssn-crypto';
import { loadSampleData } from '../../src/sample/sample-data';
import { loadRenewals, setRenewal } from '../../src/credentialing/expirations/store';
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

  it('round-trips ownership SSNs (re-encrypted under the new device key) and new location fields', async () => {
    const blob = await exportBackup('backup phrase');
    expect(await blob.text()).not.toContain('900778888');
    await fresh('second passcode');
    expect((await restoreBackup(blob, 'backup phrase')).ok).toBe(true);
    const l = (await db.locations.get('sample-loc-1'))!;
    expect(l.cred_contact_name).toBe('SAMPLE Casey Cred');
    expect(l.schedule?.Fri).toEqual({ open: true, start: '08:00', end: '12:00' });
    const o = l.ownership_interests![0];
    expect(o).not.toHaveProperty('ssn_plain');
    expect(o.ssn_last4).toBe('8888');
    expect(await decryptSsn(o.ssn_encrypted!)).toBe('900778888');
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
    const { deriveKey } = await import('../../src/core/crypto/kdf');
    const { toB64 } = await import('../../src/core/crypto/b64');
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
    const { saveTemplate } = await import('../../src/forms/pdf/store');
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

describe('import backup (Phase 6)', () => {
  it('detects encrypted, plain JSON and junk', async () => {
    const { detectBackup } = await import('../../src/backup/backup');
    expect(await detectBackup(await exportBackup('backup phrase'))).toBe('encrypted');
    const plain = { providers: [], locations: [], assignments: [], enrollments: [], payers: [], audit_log: [] };
    expect(await detectBackup(new Blob([JSON.stringify(plain)]))).toBe('plain');
    expect(await detectBackup(new Blob(['not json']))).toBe('corrupt');
  });

  it('restores a plain JSON backup with no passphrase and encrypts its SSNs', async () => {
    const { readBackup, applyRestore } = await import('../../src/backup/backup');
    const r = await readBackup(await exportBackup('backup phrase'), 'backup phrase');
    if (!r.ok) throw new Error('read failed');
    const plainFile = new Blob([JSON.stringify(r.payload)]);
    await fresh('second passcode');
    const p = await readBackup(plainFile);
    expect(p).toMatchObject({ ok: true, encrypted: false });
    if (!p.ok) return;
    expect((await applyRestore(p.payload, 'replace')).ok).toBe(true);
    const ssns = await Promise.all((await db.providers.toArray()).map((x) => decryptSsn(x.ssn_encrypted!)));
    expect(ssns.sort()).toEqual(SAMPLE_SSNS);
  });

  it('preview counts rows and existing IDs without changing anything', async () => {
    const { readBackup, previewRestore } = await import('../../src/backup/backup');
    const r = await readBackup(await exportBackup('backup phrase'), 'backup phrase');
    if (!r.ok) throw new Error('read failed');
    await db.providers.delete('sample-prov-3');
    const before = await counts();
    const pv = await previewRestore(r.payload);
    expect(pv.incoming.providers).toBe(3);
    expect(pv.existing.providers).toBe(2);
    expect(pv.current.providers).toBe(2);
    expect(pv.incoming.payers).toBe(14);
    expect(await counts()).toEqual(before);
  });

  it('Merge / Skip Existing IDs adds only new IDs and never overwrites', async () => {
    const { readBackup, applyRestore } = await import('../../src/backup/backup');
    const r = await readBackup(await exportBackup('backup phrase'), 'backup phrase');
    if (!r.ok) throw new Error('read failed');
    await db.providers.delete('sample-prov-3');
    await db.providers.update('sample-prov-1', { legal_last_name: 'SAMPLE-Edited' });
    const res = await applyRestore(r.payload, 'merge');
    expect(res).toMatchObject({ ok: true });
    if (res.ok) expect(res.counts.providers).toBe(1);
    expect(await db.providers.count()).toBe(3);
    expect((await db.providers.get('sample-prov-1'))!.legal_last_name).toBe('SAMPLE-Edited');
    expect(await db.payers.count()).toBe(14);
  });

  it('Clear All Data wipes every store incl. audit log, templates and keyring', async () => {
    const { clearAllData } = await import('../../src/backup/backup');
    const { saveTemplate } = await import('../../src/forms/pdf/store');
    await saveTemplate({ name: 'Form A', file_name: 'a.pdf', pdf_bytes: new Uint8Array([1]), mapping: {} });
    localStorage.setItem('edits_since_backup', '9');
    expect(await db.audit_log.count()).toBeGreaterThan(0);
    await clearAllData();
    await db.open();
    for (const t of db.tables) expect(await t.count(), t.name).toBe(0);
    expect(localStorage.getItem('edits_since_backup')).toBeNull();
    await setupPasscode('first passcode');
    await seedPayers();
    expect(await db.payers.count()).toBe(14);
  });
});
