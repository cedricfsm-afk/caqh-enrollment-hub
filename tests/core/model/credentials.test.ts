import { describe, expect, it } from 'vitest';
import { cdsList, compactLicense, deaFor, forState, licenseFor } from '../../../src/core/model/credentials';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Provider, ProviderLicense } from '../../../src/core/model/types';
import { globalFindings } from '../../../src/credentialing/readiness/engine';

const lic = (state: string, number: string, type = 'MD', more: Partial<ProviderLicense> = {}): ProviderLicense => ({ state, number, type, status: 'Active', issue_date: '', exp_date: '2029-01-01', ...more });
const doc = (more: Partial<Provider> = {}): Provider => ({
  ...blankProvider('p'), primary_license_state: 'TX', primary_license_number: 'T1', primary_license_exp: '2029-01-01',
  dea_number: 'AB1', dea_state: 'TX', dea_exp: '2029-01-01', licenses: [lic('TX', 'T1'), lic('FL', 'R9', 'RN'), lic('FL', 'F2')], ...more,
});
const rules = (p: Provider, state: string) => globalFindings(p, { ...blankLocation('l'), service_state: state }, '2026-12-23').map((f) => f.rule);

describe('credentials by state', () => {
  it('picks the license and DEA of the location state', () => {
    expect(licenseFor(doc(), 'TX')?.number).toBe('T1');
    expect(licenseFor(doc(), 'fl')?.number).toBe('F2'); // not the RN one
    expect(licenseFor(doc(), 'GA')).toBeNull();
    expect(deaFor(doc(), 'FL')).toBeNull();
    const two = doc({ dea_registrations: [{ id: 'x', state: 'FL', number: 'FL7', exp_date: '2028-02-02' }] });
    expect(forState(two, 'FL')).toMatchObject({ primary_license_state: 'FL', primary_license_number: 'F2', dea_number: 'FL7', dea_state: 'FL' });
    expect(forState(two, 'TX')).toBe(two);
  });

  it('flags a missing license, DEA and drug permit for that state only', () => {
    expect(rules(doc(), 'TX')).not.toEqual(expect.arrayContaining(['license.state']));
    expect(rules(doc(), 'GA')).toEqual(expect.arrayContaining(['license.state', 'dea.state']));
    expect(rules(doc(), 'GA')).not.toContain('cds.state');
    expect(rules(doc({ licenses: [lic('IL', 'I1')] }), 'IL')).toContain('cds.state');
    expect(rules(doc({ licenses: [lic('TX', 'T1', 'RN', { compact: 'Yes' })] }), 'GA')).toContain('license.compact');
  });

  it('reads the CAQH permit until the list is edited, and finds a compact license', () => {
    const p = doc({ caqh_profile: { cds: { state: 'MD', number: 'C1', exp_date: '2027-01-01' } } as Provider['caqh_profile'] });
    expect(cdsList(p)).toMatchObject([{ state: 'MD', number: 'C1' }]);
    expect(cdsList({ ...p, cds_registrations: [] })).toEqual([]);
    expect(compactLicense(doc())).toBeNull();
  });
});
