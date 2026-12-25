import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Enrollment, Location, Payer, Provider } from '../../../src/core/model/types';
import { indexReadiness } from '../../../src/credentialing/readiness/batch';
import {
  NO_FILTERS, applyFilters, collectExpirations, collectMissingDocs, countByWindow, renewalCsv, sortItems, sourceOf, toIcs, windowOf,
} from '../../../src/credentialing/expirations/items';

const TODAY = '2026-06-15';
const prov = (id: string, patch: Partial<Provider> = {}): Provider => ({
  ...blankProvider(id), legal_last_name: 'SAMPLE-Zed', legal_first_name: 'Ann', individual_npi: '1234567893', primary_license_state: 'TX', ...patch,
});

describe('windowOf', () => {
  it('buckets by days remaining at the edges', () => {
    expect([-1, 0, 30, 31, 60, 61, 90, 91].map(windowOf)).toEqual(
      ['Expired', '0–30d', '0–30d', '31–60d', '31–60d', '61–90d', '61–90d', '90+d']);
  });
});

describe('collectExpirations', () => {
  it('collects license, DEA, malpractice, board, CAQH (+120d) and dated docs', () => {
    const p = prov('p1', {
      primary_license_number: 'S1', primary_license_exp: '2026-06-15', dea_number: 'AB1234563', dea_exp: '2026-07-20',
      malpractice_exp: '2026-06-01', board_certified: 'Yes', board_cert_exp: '2027-01-01', caqh_last_attest_date: '2026-03-01',
      documents: [{ doc_type: 'CV', file_present: true, expires_on: null, verified_at: null },
        { doc_type: 'Photo ID', file_present: true, expires_on: '2026-08-30', verified_at: null }],
    });
    const items = collectExpirations([p], [], [], TODAY);
    const by = Object.fromEntries(items.map((i) => [i.type + (i.type === 'Document' ? `:${i.detail}` : ''), i]));
    expect(Object.keys(by).sort()).toEqual(['Board Cert', 'CAQH Attestation', 'DEA', 'Document:Photo ID', 'License', 'Malpractice']);
    expect(by.License).toMatchObject({ days: 0, window: '0–30d', detail: 'TX S1' });
    expect(by.Malpractice).toMatchObject({ days: -14, window: 'Expired' });
    expect(by.DEA).toMatchObject({ days: 35, window: '31–60d' });
    expect(by['CAQH Attestation']).toMatchObject({ stored_date: '2026-03-01', due: '2026-06-29', window: '0–30d' });
    expect(by['Document:Photo ID'].window).toBe('61–90d');
    expect(by['Board Cert'].window).toBe('90+d');
  });

  it('skips blank dates and DEA Exempt / N/A', () => {
    const items = collectExpirations([
      prov('a', { dea_number: 'Exempt', dea_exp: '2026-07-01' }),
      prov('b', { dea_number: 'N/A', dea_exp: '2026-07-01', primary_license_exp: 'soon' }),
    ], [], [], TODAY);
    expect(items).toEqual([]);
  });

  it('includes group documents on locations', () => {
    const l = { ...blankLocation('l1'), service_location_name: 'SAMPLE Clinic', documents: [{ doc_type: 'W-9', file_present: true, expires_on: '2026-07-01', verified_at: null }] };
    const [i] = collectExpirations([], [l], [], TODAY);
    expect(i).toMatchObject({ owner: 'SAMPLE Clinic', initials: 'Group', provider_id: null, location_id: 'l1', days: 16 });
    expect(sourceOf(i)).toEqual({ kind: 'location_doc', doc_type: 'W-9' });
  });
});

describe('filters, sort, exports', () => {
  const p1 = prov('p1', { primary_license_exp: '2026-06-20', dea_number: 'AB1', dea_exp: '2026-05-01' });
  const p2 = prov('p2', { legal_last_name: 'SAMPLE-Abe', legal_first_name: 'Bo', primary_license_exp: '2026-12-01' });
  const items = collectExpirations([p1, p2], [], [blankEnrollment('p2', 'l1', 'aetna')], TODAY);

  it('filters by type, window, payer, day and search', () => {
    expect(applyFilters(items, { ...NO_FILTERS, types: ['DEA'] })).toHaveLength(1);
    expect(applyFilters(items, { ...NO_FILTERS, window: 'Expired' }).map((i) => i.type)).toEqual(['DEA']);
    expect(applyFilters(items, { ...NO_FILTERS, payer_id: 'aetna' }).map((i) => i.provider_id)).toEqual(['p2']);
    expect(applyFilters(items, { ...NO_FILTERS, day: '2026-06-20' })).toHaveLength(1);
    expect(applyFilters(items, { ...NO_FILTERS, search: 'abe' })).toHaveLength(1);
    expect(countByWindow(items)).toEqual({ Expired: 1, '0–30d': 1, '31–60d': 0, '61–90d': 0, '90+d': 1, 'Missing Docs': 0 });
  });

  it('sorts by due, then by renewal status', () => {
    expect(sortItems(items, 'due', 1, {}).map((i) => i.due)).toEqual(['2026-05-01', '2026-06-20', '2026-12-01']);
    expect(sortItems(items, 'due', -1, {})[0].due).toBe('2026-12-01');
    const r = sortItems(items, 'renewal', -1, { [items[0].id]: 'Received' });
    expect(r[0].id).toBe(items[0].id);
  });

  it('renewal CSV has MM-DD-YYYY dates and status', () => {
    const csv = renewalCsv(sortItems(items, 'due', 1, {}), { 'p1|dea_exp': 'Requested' }, (id) => id.toUpperCase());
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Provider_or_Group,NPI,Credential_Type,Detail,Due_Date,Days_Remaining,Window,Renewal_Status,Affected_Payers');
    expect(lines[1]).toBe('"SAMPLE-Zed, Ann",1234567893,DEA,AB1,05-01-2026,-45,Expired,Requested,');
    expect(lines[3]).toMatch(/,Not Started,AETNA$/);
    expect(lines).toHaveLength(4);
  });

  it('.ics holds only type, initials and date', () => {
    const ics = toIcs(items, new Date('2026-06-15T12:00:00Z'));
    expect(ics).toContain('DTSTART;VALUE=DATE:20260501');
    expect(ics).toContain('SUMMARY:DEA expires – AZ');
    expect(ics).toContain('SUMMARY:License expires – BA');
    for (const phi of ['SAMPLE', 'Zed', 'Ann', '1234567893', 'AB1']) expect(ics).not.toContain(phi);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('extra CAQH licenses', () => {
  it('lists each other active license once and maps it back to the license', () => {
    const lic = (number: string, type: string, exp_date: string) => ({ state: 'TX', number, type, status: 'Active', issue_date: '', exp_date });
    const p = prov('p9', {
      primary_license_number: 'AP1', primary_license_exp: '2027-01-01',
      licenses: [lic('AP1', 'APN', '2027-01-01'), lic('RN2', 'RN', '2026-07-01'), lic('RN3', 'RN', '')],
    });
    const items = collectExpirations([p], [], [], TODAY).filter((i) => i.type === 'License');
    expect(items.map((i) => i.detail).sort()).toEqual(['TX AP1', 'TX RN2 · RN']);
    const extra = items.find((i) => i.detail.includes('RN2'))!;
    expect(sourceOf(extra)).toEqual({ kind: 'provider_license', number: 'RN2' });
  });

  it('works on records saved before licenses existed', () => {
    const p = prov('p10', { primary_license_number: 'S1', primary_license_exp: '2027-01-01' });
    delete p.licenses;
    expect(collectExpirations([p], [], [], TODAY).filter((i) => i.type === 'License')).toHaveLength(1);
  });
});

describe('terminated providers', () => {
  it('are left out of expirations, so the queue, CSV and .ics skip them', () => {
    const active = prov('a', { primary_license_exp: '2026-07-01' });
    const gone = prov('t', { primary_license_exp: '2026-07-01', status: 'Terminated', termination_date: '2026-06-01' });
    const items = collectExpirations([active, gone], [], [], TODAY);
    expect(items.map((i) => i.provider_id)).toEqual(['a']);
    expect(items).toHaveLength(1); // the CSV and .ics are built from this list
  });
});

describe('group license and liability', () => {
  const l: Location = {
    ...blankLocation('l1'), service_location_name: 'SAMPLE Clinic', group_license_state: 'TX', group_license_number: 'FAC1', group_license_type: 'Clinic',
    group_license_exp_date: '2026-07-05', group_malpractice_carrier: 'SAMPLE Mutual', group_malpractice_exp_date: '2026-06-01',
  };

  it('are tracked per location, and a group license expiring in 20 days is in 0–30d', () => {
    const [lic, liab] = collectExpirations([prov('p1')], [l], [blankEnrollment('p1', 'l1', 'aetna'), blankEnrollment('p1', 'l2', 'uhc')], TODAY);
    expect(lic).toMatchObject({ type: 'License', detail: 'Group license · TX FAC1 · Clinic', days: 20, window: '0–30d', owner: 'SAMPLE Clinic', payer_ids: ['aetna'] });
    expect(liab).toMatchObject({ type: 'Malpractice', detail: 'Group liability · SAMPLE Mutual', window: 'Expired' });
    expect(sourceOf(lic)).toEqual({ kind: 'location_field', field: 'group_license_exp_date' });
  });

  it('are skipped on records saved before the fields existed', () => {
    const old = { ...l };
    delete old.group_license_exp_date;
    delete old.group_malpractice_exp_date;
    expect(collectExpirations([], [old], [], TODAY)).toEqual([]);
  });
});

describe('affected payers', () => {
  it('lists each live payer once; terminated providers and termination requests do not count', () => {
    const p = prov('p1', { primary_license_exp: '2026-07-01' });
    const gone = prov('t', { status: 'Terminated' });
    const l = { ...blankLocation('l1'), group_license_exp_date: '2026-07-01' };
    const enr: Enrollment[] = [
      blankEnrollment('p1', 'l1', 'aetna'), blankEnrollment('p1', 'l2', 'aetna'), blankEnrollment('p1', 'l1', 'uhc'),
      { ...blankEnrollment('p1', 'l1', 'cigna'), enrollment_action: 'Termination' }, blankEnrollment('t', 'l1', 'molina'),
    ];
    const items = collectExpirations([p, gone], [l], enr, TODAY);
    expect(items.map((i) => i.payer_ids)).toEqual([['aetna', 'uhc'], ['aetna', 'uhc']]);
  });
});

describe('missing documents', () => {
  const payers = ['aetna', 'superior', 'tmhp', 'triwest', 'wellmed'].map((payer_id) => ({ payer_id, name: payer_id, is_custom: false }) as Payer);
  const missing = (providers: Provider[], locations: Location[], enrollments: Enrollment[]) => collectMissingDocs(providers, locations, enrollments,
    indexReadiness({ providers, locations, enrollments, payers, assignments: [] }, new Set(), TODAY));
  const brief = (items: ReturnType<typeof missing>) => items.map((i) => `${i.owner}: ${i.detail} (${i.payer_ids.join(',')})`);
  const l1 = { ...blankLocation('l1'), service_location_name: 'SAMPLE Clinic' };
  const doc = (doc_type: string, expires_on: string | null = null) => ({ doc_type, file_present: true, expires_on, verified_at: null });

  it('a provider with no enrollments has none, and a payer that needs none adds none', () => {
    expect(missing([prov('p1')], [l1], [])).toEqual([]);
    expect(missing([prov('p1')], [l1], [blankEnrollment('p1', 'l1', 'aetna')])).toEqual([]);
  });

  it('counts a group document once per location, whoever and however many payers need it', () => {
    const l2 = { ...blankLocation('l2'), service_location_name: 'SAMPLE Two', documents: ['IRS CP-575/147C', '5%+ Ownership Disclosure', 'EFT / Voided Check'].map((d) => doc(d)) };
    const items = missing([prov('p1'), prov('p2')], [l1, l2], [
      blankEnrollment('p1', 'l1', 'tmhp'), blankEnrollment('p1', 'l1', 'superior'), blankEnrollment('p2', 'l1', 'tmhp'), blankEnrollment('p2', 'l2', 'tmhp'),
    ]);
    expect(brief(items)).toEqual([
      'SAMPLE Clinic: IRS CP-575/147C (tmhp,superior)', 'SAMPLE Clinic: W-9 (tmhp,superior)', 'SAMPLE Clinic: 5%+ Ownership Disclosure (tmhp,superior)',
      'SAMPLE Clinic: EFT / Voided Check (tmhp,superior)', 'SAMPLE Two: W-9 (tmhp)',
    ]);
    expect(items[0]).toMatchObject({ due: '', days: null, window: 'Missing Docs', provider_id: null });
  });

  it('leaves out terminated providers, termination requests, and documents that are on file but expired', () => {
    const all = ['CV', 'State CSR', 'Board Cert', 'Signed Attestation'].map((d) => doc(d));
    const p = prov('p1', { documents: [...all, doc('Malpractice COI', '2026-01-01')] });
    expect(missing([p], [l1], [blankEnrollment('p1', 'l1', 'triwest')])).toEqual([]);
    expect(missing([prov('t', { status: 'Terminated' })], [l1], [blankEnrollment('t', 'l1', 'tmhp')])).toEqual([]);
    expect(missing([prov('p2')], [l1], [{ ...blankEnrollment('p2', 'l1', 'tmhp'), enrollment_action: 'Termination' }])).toEqual([]);
  });

  it('sort last by date and never reach the .ics', () => {
    const p = prov('p1', { primary_license_exp: '2026-07-01' });
    const enr = [blankEnrollment('p1', 'l1', 'wellmed')];
    const items = [...missing([p], [l1], enr), ...collectExpirations([p], [l1], enr, TODAY)];
    expect(items.length).toBeGreaterThan(2);
    for (const dir of [1, -1] as const) expect(sortItems(items, 'due', dir, {})[0].type).toBe('License');
    expect(toIcs(items).match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(applyFilters(items, { ...NO_FILTERS, window: 'Missing Docs' })).toHaveLength(items.length - 1);
  });
});
