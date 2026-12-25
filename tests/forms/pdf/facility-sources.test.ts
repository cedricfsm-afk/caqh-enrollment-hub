import { describe, expect, it } from 'vitest';
import { blankAssignment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { resolveText, type FillContext } from '../../../src/forms/pdf/sources';
import { GETTERS, type RowCtx } from '../../../src/forms/roster/presets';
import type { Location } from '../../../src/core/model/types';

const loc: Location = {
  ...blankLocation('l1'), service_address_1: '1 Sample Rd', service_city: 'Austin', service_state: 'TX', service_zip: '78701',
  cred_contact_name: 'SAMPLE Casey', cred_contact_title: 'Coordinator', cred_contact_phone: '512-555-0000', cred_contact_email: 'c@example.invalid',
  schedule: { ...blankLocation('x').schedule!, Tue: { open: true, start: '07:30', end: '16:00' } },
  ownership_interests: [{ id: 'o1', full_name: 'SAMPLE Owner', address: '1 Sample Rd', ownership_pct: '60', interest_type: 'Owner', relationship: 'Self', ssn_encrypted: null, ssn_last4: '9999' }],
};
const ctx = (over: Partial<FillContext> = {}): FillContext => ({
  provider: blankProvider('p1'), location: loc, assignment: blankAssignment('p1', 'l1'), ssnFull: '', today: '2026-12-21', ...over,
});

describe('Facility/Group sources', () => {
  it('fills Contracting Contact from the location credentialing contact', () => {
    expect(resolveText('location.contracting.name', ctx())).toBe('SAMPLE Casey');
    expect(resolveText('location.contracting.title', ctx())).toBe('Coordinator');
    expect(resolveText('location.contracting.phone', ctx())).toBe('512-555-0000');
    expect(resolveText('location.contracting.street', ctx())).toBe('1 Sample Rd');
    expect(resolveText('location.cred.email', ctx())).toBe('c@example.invalid');
  });

  it('uses the location schedule when the provider has no office hours there', () => {
    expect(resolveText('location.office_hours', ctx())).toBe('Tue 7:30 AM-4:00 PM');
    expect(resolveText('location.hours.1.morning', ctx())).not.toBe('');
    const a = { ...blankAssignment('p1', 'l1'), office_hours: 'Mon 9:00 AM-1:00 PM' };
    expect(resolveText('location.office_hours', ctx({ assignment: a }))).toBe('Mon 9:00 AM-1:00 PM');
  });

  it('offers owners with a masked SSN only', () => {
    expect(resolveText('location.owner.0.name', ctx())).toBe('SAMPLE Owner');
    expect(resolveText('location.owner.0.pct', ctx())).toBe('60');
    expect(resolveText('location.owner.0.ssn_masked', ctx())).toBe('***-**-9999');
    expect(resolveText('location.owner.1.name', ctx())).toBe('');
  });

  it('roster columns: contracting contact and schedule', () => {
    const r = { location: loc, assignment: blankAssignment('p1', 'l1'), provider: blankProvider('p1') } as unknown as RowCtx;
    expect(GETTERS.Contracting_Contact_Name(r, {} as never)).toBe('SAMPLE Casey');
    expect(GETTERS.Office_Hours(r, {} as never)).toBe('Tue 7:30 AM-4:00 PM');
  });
});
