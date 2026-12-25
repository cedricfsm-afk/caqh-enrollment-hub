import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/core/db/db';
import { seedPayers } from '../../src/core/db/payers';
import { lock, setupPasscode } from '../../src/core/crypto/keyring';
import { decryptSsn } from '../../src/core/crypto/ssn-crypto';
import { loadSampleData } from '../../src/sample/sample-data';
import { isValidNpi } from '../../src/core/validation/npi';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('sample passcode');
  await seedPayers();
});

describe('isValidNpi', () => {
  it('applies the CMS Luhn check with the 80840 prefix', () => {
    expect(isValidNpi('1234567893')).toBe(true);
    expect(isValidNpi('1234567890')).toBe(false);
    expect(isValidNpi('123456789')).toBe(false);
    expect(isValidNpi('12345678a3')).toBe(false);
  });
});

describe('loadSampleData', () => {
  it('loads 3 providers and 2 TX locations with valid NPIs', async () => {
    await loadSampleData();
    const providers = await db.providers.toArray();
    const locations = await db.locations.toArray();
    expect(providers).toHaveLength(3);
    expect(locations).toHaveLength(2);
    expect(locations.every((l) => l.service_state === 'TX')).toBe(true);
    expect(new Set(locations.map((l) => l.group_npi)).size).toBe(2);
    for (const n of [...providers.map((p) => p.individual_npi), ...locations.map((l) => l.group_npi)]) {
      expect(isValidNpi(n), n).toBe(true);
    }
    expect(providers.every((p) => p.legal_last_name.includes('SAMPLE'))).toBe(true);
  });

  it('assigns every provider, one to both locations', async () => {
    await loadSampleData();
    const a = await db.assignments.toArray();
    const counts = new Map<string, number>();
    a.forEach((x) => counts.set(x.provider_id, (counts.get(x.provider_id) ?? 0) + 1));
    expect(counts.size).toBe(3);
    expect([...counts.values()]).toContain(2);
  });

  it('creates at least 4 enrollments with mixed statuses', async () => {
    await loadSampleData();
    const e = await db.enrollments.toArray();
    expect(e.length).toBeGreaterThanOrEqual(4);
    expect(new Set(e.map((x) => x.status)).size).toBeGreaterThanOrEqual(3);
  });

  it('stores 900-series SSNs encrypted', async () => {
    await loadSampleData();
    for (const p of await db.providers.toArray()) {
      expect(p.ssn_encrypted).not.toBeNull();
      const ssn = await decryptSsn(p.ssn_encrypted!);
      expect(ssn).toMatch(/^9\d{8}$/);
      expect(ssn.slice(-4)).toBe(p.ssn_last4);
    }
  });

  it('includes a 7-month unexplained gap and a license expiring within 30 days', async () => {
    await loadSampleData();
    const ps = await db.providers.toArray();
    expect(ps.some((p) => p.work_history.some((w) => w.gap_explanation === '') && p.work_history.length >= 2)).toBe(true);
    const soon = ps.find((p) => {
      const days = (Date.parse(p.primary_license_exp) - Date.now()) / 86_400_000;
      return days >= 0 && days <= 30;
    });
    expect(soon).toBeTruthy();
  });

  it('is idempotent', async () => {
    await loadSampleData();
    await loadSampleData();
    expect(await db.providers.count()).toBe(3);
  });
});
