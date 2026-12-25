import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { remove, upsert } from '../../../src/core/db/repo';
import { blankProvider } from '../../../src/core/model/factories';
import { maskSsn } from '../../../src/core/model/ssn';
import { unlocked } from '../../unlocked';

beforeEach(async () => {
  await unlocked();
});

const log = () => db.audit_log.orderBy('timestamp').toArray();

describe('repository audit logging', () => {
  it('create logs CREATE with snapshot_before null', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'Doe', legal_first_name: 'Jane' };
    await upsert('providers', p, 'ui');
    const [e] = await log();
    expect(e.action_type).toBe('CREATE');
    expect(e.entity_type).toBe('providers');
    expect(e.entity_id).toBe('p1');
    expect(e.entity_label).toBe('Doe, Jane');
    expect(e.snapshot_before).toBeNull();
    expect(await db.providers.get('p1')).toBeTruthy();
  });

  it('update logs only changed fields', async () => {
    const p = { ...blankProvider('p1'), legal_last_name: 'Doe' };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, legal_last_name: 'Smith', dob: '1980-01-02' }, 'ui');
    const entries = await log();
    expect(entries).toHaveLength(2);
    expect(entries[1].action_type).toBe('UPDATE');
    expect(entries[1].changes).toEqual([
      { field: 'legal_last_name', before: 'Doe', after: 'Smith' },
      { field: 'dob', before: '', after: '1980-01-02' },
    ]);
  });

  it('an unchanged save writes no audit entry', async () => {
    const p = blankProvider('p1');
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p }, 'ui');
    expect(await db.audit_log.count()).toBe(1);
  });

  it('never logs an SSN or its ciphertext', async () => {
    const p = { ...blankProvider('p1'), ssn_last4: '1111', ssn_encrypted: { iv: 'IVAAAA', ct: 'CIPHERONE' } };
    await upsert('providers', p, 'ui');
    await upsert('providers', { ...p, ssn_last4: '2222', ssn_encrypted: { iv: 'IVBBBB', ct: 'CIPHERTWO' } }, 'ui');
    const entries = await log();
    expect(entries[1].changes).toEqual([{ field: 'ssn', before: '***-**-1111', after: '***-**-2222' }]);
    // ids and timestamps are excluded: UUID hex can look like digit groups.
    const json = JSON.stringify(entries.map((e) => [e.changes, e.snapshot_before, e.entity_label]));
    expect(json).not.toMatch(/\b\d{3}-?\d{2}-?\d{4}\b/);
    expect(json).not.toMatch(/CIPHER|IVAAAA|IVBBBB/);
  });

  it('remove logs DELETE with a snapshot', async () => {
    await upsert('providers', { ...blankProvider('p1'), legal_last_name: 'Doe' }, 'ui');
    await remove('providers', 'p1', 'ui');
    const entries = await log();
    expect(entries[1].action_type).toBe('DELETE');
    expect((entries[1].snapshot_before as { legal_last_name: string }).legal_last_name).toBe('Doe');
    expect(await db.providers.get('p1')).toBeUndefined();
  });

  it('maskSsn formats last 4', () => {
    expect(maskSsn('1234')).toBe('***-**-1234');
    expect(maskSsn('')).toBe('');
  });
});
