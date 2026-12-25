import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { remove, upsert } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { encryptSsn, decryptSsn } from '../../../src/core/crypto/ssn-crypto';
import { loadSampleData } from '../../../src/sample/sample-data';
import { blankProvider } from '../../../src/core/model/factories';
import {
  AUDIT_CSV_HEADERS, auditCsv, laterChanges, logPdfGeneration, pruneOlderThan, revertBlocker, revertEntry, showValue,
} from '../../../src/credentialing/audit/audit';

const log = () => db.audit_log.orderBy('timestamp').toArray();
const last = async () => (await log()).at(-1)!;

beforeEach(async () => {
  lock();
  localStorage.clear();
  await db.delete();
  await db.open();
  await setupPasscode('test passcode');
  await seedPayers();
});

describe('one-click revert', () => {
  it('restores snapshot_before, logs REVERT and marks the entry reverted', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-Doe', legal_first_name: 'Jane' };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-Smith' }, 'ui');
    const upd = await last();
    const r = await revertEntry(upd.log_id);
    expect(r).toMatchObject({ ok: true, changed: true });
    expect((await db.providers.get('p1'))!.legal_last_name).toBe('SAMPLE-Doe');
    const rev = await last();
    expect(rev.action_type).toBe('REVERT');
    expect(rev.changes).toEqual([{ field: 'legal_last_name', before: 'SAMPLE-Smith', after: 'SAMPLE-Doe' }]);
    expect((await db.audit_log.get(upd.log_id))!.reverted).toBe(true);
    expect(revertBlocker((await db.audit_log.get(upd.log_id))!)).toBe('Already reverted.');
    expect(revertBlocker(rev)).not.toBeNull();
  });

  it('reverting CREATE deletes the record; reverting DELETE brings it back', async () => {
    await upsert('providers', { ...blankProvider('p1'), legal_last_name: 'SAMPLE-A' }, 'ui');
    const created = await last();
    await remove('providers', 'p1', 'ui');
    const deleted = await last();
    expect((await revertEntry(deleted.log_id)).ok).toBe(true);
    expect((await db.providers.get('p1'))!.legal_last_name).toBe('SAMPLE-A');
    expect((await revertEntry(created.log_id)).ok).toBe(true);
    expect(await db.providers.get('p1')).toBeUndefined();
    expect((await last()).action_type).toBe('REVERT');
  });

  it('works on compound keys (enrollments) and re-runs readiness', async () => {
    await loadSampleData();
    const [e] = await db.enrollments.toArray();
    await upsert('enrollments', { ...e, status: 'Approved' }, 'ui');
    const upd = await last();
    const r = await revertEntry(upd.log_id);
    expect(r.ok && r.readiness).toBeTruthy();
    expect((await db.enrollments.get([e.provider_id, e.location_id, e.payer_id]))!.status).toBe(e.status);
  });

  it('keeps the current SSN: the log never holds it', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-A', ssn_encrypted: await encryptSsn('123456789'), ssn_last4: '6789' };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-B' }, 'ui');
    const r = await revertEntry((await last()).log_id);
    expect(r).toMatchObject({ ok: true, ssnKept: false });
    const now = (await db.providers.get('p1'))!;
    expect(await decryptSsn(now.ssn_encrypted!)).toBe('123456789');
    expect(JSON.stringify(await log())).not.toContain('123456789');
  });

  it('counts later changes that a revert would also undo', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-A' };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-B' }, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'SAMPLE-C' }, 'ui');
    const all = await log();
    expect(laterChanges(all[1], all)).toBe(1);
  });

  it('roster exports and PDF generation are not revertible', async () => {
    await logPdfGeneration('Form A', ['SAMPLE-Doe, Jane'], true);
    const e = await last();
    expect(e.action_type).toBe('PDF_FORM_GENERATE');
    expect(e.changes).toEqual([
      { field: 'providers', before: null, after: 'SAMPLE-Doe, Jane' }, { field: 'full_ssn_filled', before: null, after: 'Yes' },
    ]);
    expect(revertBlocker(e)).not.toBeNull();
    expect(await revertEntry(e.log_id)).toMatchObject({ ok: false });
  });
});

describe('prune and CSV', () => {
  it('prunes only entries older than 90 days', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const base = { action_type: 'UPDATE' as const, entity_type: 'providers', entity_id: 'x', entity_label: 'x', source: 'ui', changes: [], snapshot_before: null, reverted: false };
    await db.audit_log.bulkAdd([
      { ...base, log_id: 'old', timestamp: '2026-09-01T00:00:00.000Z' },
      { ...base, log_id: 'new', timestamp: '2026-12-01T00:00:00.000Z' },
    ]);
    expect(await pruneOlderThan(90, now)).toBe(1);
    expect((await db.audit_log.toArray()).map((e) => e.log_id)).toEqual(['new']);
  });

  it('CSV has one row per field, masks SSNs, and neutralizes formulas', async () => {
    const base = { entity_type: 'providers', entity_id: 'p1', entity_label: '=HYPERLINK()', source: 'ui', snapshot_before: null, reverted: false };
    await db.audit_log.bulkAdd([
      { ...base, log_id: 'a', timestamp: '2026-12-01T00:00:00.000Z', action_type: 'UPDATE',
        changes: [{ field: 'ssn', before: '***-**-1111', after: '***-**-2222' }, { field: 'notes', before: '', after: 'SSN 123-45-6789' }] },
      { ...base, log_id: 'b', timestamp: '2026-12-02T00:00:00.000Z', action_type: 'CREATE', changes: [] },
    ]);
    const csv = auditCsv(await db.audit_log.toArray());
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe(AUDIT_CSV_HEADERS.join(','));
    expect(lines).toHaveLength(4);
    expect(csv).not.toContain('123-45-6789');
    expect(csv).toContain('***-**-6789');
    expect(csv).toContain("'=HYPERLINK()");
  });

  it('showValue masks raw SSN-ish values in ssn fields', () => {
    expect(showValue('ssn', '123456789')).toBe('***-**-6789');
    expect(showValue('ssn', '***-**-1234')).toBe('***-**-1234');
    expect(showValue('npi', '1234567893')).toBe('1234567893');
  });
});
