import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../src/model/factories';
import type { Provider } from '../../src/model/types';
import {
  NO_FILTERS, applyFilters, collectExpirations, countByWindow, renewalCsv, sortItems, sourceOf, toIcs, windowOf,
} from '../../src/expirations/items';

const TODAY = '2026-06-15';
const prov = (id: string, patch: Partial<Provider> = {}): Provider => ({
  ...blankProvider(id), legal_last_name: 'SAMPLE-Zed', legal_first_name: 'Ann', individual_npi: '1234567893', ...patch,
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
    const items = collectExpirations([p], [], TODAY);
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
    ], [], TODAY);
    expect(items).toEqual([]);
  });

  it('includes group documents on locations', () => {
    const l = { ...blankLocation('l1'), service_location_name: 'SAMPLE Clinic', documents: [{ doc_type: 'W-9', file_present: true, expires_on: '2026-07-01', verified_at: null }] };
    const [i] = collectExpirations([], [l], TODAY);
    expect(i).toMatchObject({ owner: 'SAMPLE Clinic', initials: 'Group', provider_id: null, location_id: 'l1', days: 16 });
    expect(sourceOf(i)).toEqual({ kind: 'location_doc', doc_type: 'W-9' });
  });
});

describe('filters, sort, exports', () => {
  const p1 = prov('p1', { primary_license_exp: '2026-06-20', dea_number: 'AB1', dea_exp: '2026-05-01' });
  const p2 = prov('p2', { legal_last_name: 'SAMPLE-Abe', legal_first_name: 'Bo', primary_license_exp: '2026-12-01' });
  const items = collectExpirations([p1, p2], [], TODAY);
  const enr = [blankEnrollment('p2', 'l1', 'aetna')];

  it('filters by type, window, payer, day and search', () => {
    expect(applyFilters(items, { ...NO_FILTERS, types: ['DEA'] }, enr)).toHaveLength(1);
    expect(applyFilters(items, { ...NO_FILTERS, window: 'Expired' }, enr).map((i) => i.type)).toEqual(['DEA']);
    expect(applyFilters(items, { ...NO_FILTERS, payer_id: 'aetna' }, enr).map((i) => i.provider_id)).toEqual(['p2']);
    expect(applyFilters(items, { ...NO_FILTERS, day: '2026-06-20' }, enr)).toHaveLength(1);
    expect(applyFilters(items, { ...NO_FILTERS, search: 'abe' }, enr)).toHaveLength(1);
    expect(countByWindow(items)).toEqual({ Expired: 1, '0–30d': 1, '31–60d': 0, '61–90d': 0, '90+d': 1 });
  });

  it('sorts by due, then by renewal status', () => {
    expect(sortItems(items, 'due', 1, {}).map((i) => i.due)).toEqual(['2026-05-01', '2026-06-20', '2026-12-01']);
    expect(sortItems(items, 'due', -1, {})[0].due).toBe('2026-12-01');
    const r = sortItems(items, 'renewal', -1, { [items[0].id]: 'Received' });
    expect(r[0].id).toBe(items[0].id);
  });

  it('renewal CSV has MM-DD-YYYY dates and status', () => {
    const csv = renewalCsv(sortItems(items, 'due', 1, {}), { 'p1|dea_exp': 'Requested' });
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Provider_or_Group,NPI,Credential_Type,Detail,Due_Date,Days_Remaining,Window,Renewal_Status');
    expect(lines[1]).toBe('"SAMPLE-Zed, Ann",1234567893,DEA,AB1,05-01-2026,-45,Expired,Requested');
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
    const items = collectExpirations([p], [], TODAY).filter((i) => i.type === 'License');
    expect(items.map((i) => i.detail).sort()).toEqual(['TX AP1', 'TX RN2 · RN']);
    const extra = items.find((i) => i.detail.includes('RN2'))!;
    expect(sourceOf(extra)).toEqual({ kind: 'provider_license', number: 'RN2' });
  });

  it('works on records saved before licenses existed', () => {
    const p = prov('p10', { primary_license_number: 'S1', primary_license_exp: '2027-01-01' });
    delete p.licenses;
    expect(collectExpirations([p], [], TODAY).filter((i) => i.type === 'License')).toHaveLength(1);
  });
});

describe('terminated providers', () => {
  it('are left out of expirations, so the queue, CSV and .ics skip them', () => {
    const active = prov('a', { primary_license_exp: '2026-07-01' });
    const gone = prov('t', { primary_license_exp: '2026-07-01', status: 'Terminated', termination_date: '2026-06-01' });
    const items = collectExpirations([active, gone], [], TODAY);
    expect(items.map((i) => i.provider_id)).toEqual(['a']);
    expect(items).toHaveLength(1); // the CSV and .ics are built from this list
  });
});
