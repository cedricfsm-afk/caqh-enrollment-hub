import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { upsert } from '../../../src/core/db/repo';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { blankProvider } from '../../../src/core/model/factories';
import type { Provider } from '../../../src/core/model/types';
import { duplicateFindings, findDuplicates, similarity } from '../../../src/credentialing/readiness/duplicates';
import { ignorePair, loadReadinessIndex } from '../../../src/credentialing/readiness/batch';
import { defaultChoices, mergeProviders, mergedProvider } from '../../../src/credentialing/readiness/merge';
import { loadSampleData } from '../../../src/sample/sample-data';

const prov = (id: string, patch: Partial<Provider>): Provider => ({ ...blankProvider(id), ...patch });

describe('findDuplicates', () => {
  it('same NPI or CAQH ID is exact; DOB + similar name or same license is near', () => {
    const a = prov('a', { legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Alicia', dob: '1979-04-12', individual_npi: '1987654328', caqh_id: '1' });
    const pairs = findDuplicates([
      a,
      prov('b', { legal_last_name: 'Other', individual_npi: '1987654328' }),
      prov('c', { legal_last_name: 'Other2', caqh_id: '1' }),
      prov('d', { legal_last_name: 'Riviera', legal_first_name: 'Alicia', dob: '1979-04-12' }),
      prov('e', { legal_last_name: 'Zed', primary_license_state: 'TX', primary_license_number: 's9001' }),
      prov('f', { legal_last_name: 'Zork', primary_license_state: 'TX', primary_license_number: 'S9001' }),
      prov('g', { legal_last_name: 'Smith', legal_first_name: 'Ann', dob: '1979-04-12' }),
    ]);
    const kinds = Object.fromEntries(pairs.map((p) => [p.key, p.kind]));
    expect(kinds).toEqual({ 'a|b': 'exact', 'a|c': 'exact', 'a|d': 'near', 'e|f': 'near' });
  });
  it('documents the name threshold: one typo in a 12-letter name passes, a different name fails', () => {
    expect(similarity('riveraalicia', 'rivieraalicia')).toBeGreaterThanOrEqual(0.85);
    expect(similarity('riveraalicia', 'smithann')).toBeLessThan(0.85);
  });
  it('exact pairs block; ignored near pairs drop out, exact ones never do', () => {
    const pairs = findDuplicates([
      prov('a', { legal_last_name: 'X', individual_npi: '1', dob: '2000-01-01', legal_first_name: 'Al' }),
      prov('b', { legal_last_name: 'X', individual_npi: '1' }),
      prov('c', { legal_last_name: 'X', legal_first_name: 'Al', dob: '2000-01-01' }),
    ]);
    const all = new Set(pairs.map((p) => p.key));
    expect(duplicateFindings('a', pairs).map((f) => f.severity).sort()).toEqual(['BLOCKER', 'WARN']);
    expect(duplicateFindings('a', pairs, all).map((f) => f.severity)).toEqual(['BLOCKER']);
  });
});

describe('merge', () => {
  beforeEach(async () => {
    lock();
    await db.delete();
    await db.open();
    await setupPasscode('long enough');
    await seedPayers();
    await loadSampleData();
  });

  it('picks kept values by default, fills blanks from the other, combines lists', () => {
    const keep = prov('k', { legal_last_name: 'A', caqh_id: '', languages: ['English'], documents: [{ doc_type: 'CV', file_present: false, expires_on: null, verified_at: null }] });
    const drop = prov('d', { legal_last_name: 'B', caqh_id: '42', languages: ['Spanish'], documents: [{ doc_type: 'CV', file_present: true, expires_on: null, verified_at: null }] });
    const c = defaultChoices(keep, drop);
    expect(c).toMatchObject({ legal_last_name: 'keep', caqh_id: 'drop' });
    const m = mergedProvider(keep, drop, c);
    expect(m).toMatchObject({ provider_id: 'k', legal_last_name: 'A', caqh_id: '42', languages: ['English', 'Spanish'] });
    expect(m.documents).toEqual([expect.objectContaining({ doc_type: 'CV', file_present: true })]);
  });

  it('moves assignments + enrollments, deletes the duplicate, logs MERGE, clears the duplicate flag', async () => {
    const rivera = (await db.providers.get('sample-prov-1'))!;
    await upsert('providers', { ...rivera, provider_id: 'dup-1', legal_first_name: 'Alicia M' }, 'ui');
    await upsert('assignments', { provider_id: 'dup-1', location_id: 'sample-loc-2', is_primary_location: true, office_hours: '', accepting_new_patients: '', location_effective_date: '', location_status: '' }, 'ui');
    await upsert('enrollments', { ...(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna']))!, provider_id: 'dup-1', location_id: 'sample-loc-2' }, 'ui');
    let idx = await loadReadinessIndex();
    expect(idx.duplicates.map((d) => d.kind)).toEqual(['exact']);
    expect(idx.byEnrollment.get('dup-1|sample-loc-2|aetna')?.findings.some((f) => f.rule.startsWith('dup.exact'))).toBe(true);

    const keep = (await db.providers.get('sample-prov-1'))!;
    const drop = (await db.providers.get('dup-1'))!;
    await mergeProviders(keep, drop, defaultChoices(keep, drop));

    expect(await db.providers.get('dup-1')).toBeUndefined();
    expect(await db.assignments.where('provider_id').equals('dup-1').count()).toBe(0);
    const moved = await db.assignments.get(['sample-prov-1', 'sample-loc-2']);
    expect(moved?.is_primary_location).toBe(false); // kept record already has a primary
    expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-2', 'aetna'])).toBeDefined();
    expect(await db.audit_log.filter((e) => e.action_type === 'MERGE').count()).toBeGreaterThan(0);
    idx = await loadReadinessIndex();
    expect(idx.duplicates).toEqual([]);
  });

  it('"Not a duplicate" hides a near pair', async () => {
    await upsert('providers', prov('near-1', { legal_last_name: 'SAMPLE-Nguyen', legal_first_name: 'Grace', dob: '1990-02-18' }), 'ui');
    let idx = await loadReadinessIndex();
    expect(idx.duplicates).toHaveLength(1);
    await ignorePair(idx.duplicates[0].key);
    idx = await loadReadinessIndex();
    expect(idx.ignored.has(idx.duplicates[0].key)).toBe(true);
    expect([...idx.byEnrollment.values()].flatMap((r) => r.findings).some((f) => f.rule.startsWith('dup.'))).toBe(false);
  });
});

describe('mergedProvider licenses', () => {
  it('unions licenses by state + number and keeps policies when the kept record has none', () => {
    const lic = (number: string) => ({ state: 'TX', number, type: 'RN', status: '', issue_date: '', exp_date: '' });
    const pol = { carrier: 'SAMPLE Mutual', policy_no: 'P-1', per_claim: '', aggregate: '', effective_date: '', exp_date: '' };
    const keep = { ...blankProvider('k'), licenses: [lic('A1')] };
    const drop = { ...blankProvider('d'), licenses: [lic('a1'), lic('B2')], malpractice_policies: [pol] };
    const out = mergedProvider(keep, drop, defaultChoices(keep, drop));
    expect(out.licenses?.map((l) => l.number)).toEqual(['A1', 'B2']);
    expect(out.malpractice_policies).toEqual([pol]);
  });
});
