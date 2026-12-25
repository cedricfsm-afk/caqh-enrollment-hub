// Synthetic data only.
import { describe, expect, it } from 'vitest';
import { blankAssignment, blankLocation } from '../../../src/core/model/factories';
import type { CaqhLocationDetails, CaqhPracticeLocation } from '../../../src/core/model/types';
import { applySameAsService, assignmentPatch, locationPatch, matchLocation, planFill } from '../../../src/imports/caqh/caqh-fill';

const details = (over: Partial<CaqhLocationDetails> = {}): CaqhLocationDetails => ({
  office_type: 'Primary Practice', county: 'Sample County', email: 'office@example.test', fax: '210-555-0199',
  correspondence_here: 'Yes', mailing: null, group_npi: '1987654328', group_medicaid_number: 'GM1', group_medicare_number: '',
  w9_name: 'SAMPLE Group LLC', group_name: '', tax_id: '900000001', tax_id_type: 'Group', phone_24_7: 'No',
  phone_coverage_type: 'Answering Service', handicap_accessible: 'Yes', accepting_new_patients: 'Yes',
  office_hours: 'Mon 8:00 AM-5:00 PM', office_manager: { name: 'Pat Example', phone: '210-555-0150', fax: '', email: 'pat@example.test' },
  billing: null, payee: null, check_payable_to: '', ...over,
});
const caqh = (over: Partial<CaqhLocationDetails> = {}): CaqhPracticeLocation => ({
  name: 'SAMPLE Clinic', address_1: '1 Sample Rd', address_2: 'Ste 2', city: 'Sampleburg', state: 'tx', zip: '79990-1111',
  phone: '940-555-0100', details: details(over),
});

describe('locationPatch', () => {
  it('maps every CAQH clinic field to the location', () => {
    expect(locationPatch(caqh())).toEqual({
      service_location_name: 'SAMPLE Clinic', service_address_1: '1 Sample Rd', service_address_2: 'Ste 2',
      service_city: 'Sampleburg', service_state: 'TX', service_zip: '79990-1111', service_phone: '940-555-0100',
      group_name: 'SAMPLE Group LLC', dba_name: 'SAMPLE Clinic', group_npi: '1987654328', ein_tin: '900000001',
      service_county: 'Sample', service_fax: '210-555-0199', service_email: 'office@example.test', group_medicaid_number: 'GM1',
      office_manager_name: 'Pat Example', office_manager_phone: '210-555-0150', office_manager_email: 'pat@example.test',
      handicap_accessible: 'Yes', after_hours_access: 'Yes',
      correspondence_address_same: 'Yes', correspondence_address_1: '1 Sample Rd, Ste 2', correspondence_city: 'Sampleburg',
      correspondence_state: 'TX', correspondence_zip: '79990-1111',
    });
  });

  it('uses the mailing address and the billing contact address when CAQH has them', () => {
    const p = locationPatch(caqh({
      mailing: { address_1: 'PO Box 1', address_2: '', city: 'Mailtown', state: 'TX', zip: '79000' },
      billing: { name: 'Bill', address_1: '77 Billing Way', address_2: '', city: 'Billtown', state: 'TX', zip: '79100' },
    }));
    expect(p).toMatchObject({
      correspondence_address_same: 'No', correspondence_address_1: 'PO Box 1', correspondence_city: 'Mailtown', correspondence_zip: '79000',
      billing_address_same: 'No', billing_address_1: '77 Billing Way', billing_city: 'Billtown', billing_zip: '79100',
    });
  });

  it('works for the simple layout with no details', () => {
    const { details: _d, ...bare } = caqh();
    expect(Object.keys(locationPatch(bare))).toEqual(['service_location_name', 'service_address_1', 'service_address_2',
      'service_city', 'service_state', 'service_zip', 'service_phone']);
  });
});

describe('planFill', () => {
  it('fills blanks and asks before replacing a value the user typed', () => {
    const cur = { ...blankLocation('L1'), group_name: 'My Own Name', service_phone: '(940) 555-0100', service_fax: '' };
    const plan = planFill(cur, locationPatch(caqh()));
    expect(plan.updates).toMatchObject({ service_fax: '210-555-0199', service_address_1: '1 Sample Rd', service_county: 'Sample' });
    expect(plan.updates).not.toHaveProperty('group_name');
    expect(plan.updates).not.toHaveProperty('service_phone'); // same number, other format
    expect(plan.conflicts).toEqual([{ field: 'group_name', label: 'Group legal name', current: 'My Own Name', incoming: 'SAMPLE Group LLC' }]);
  });

  it('treats default flags on a blank address as empty', () => {
    const plan = planFill(blankLocation('L1'), locationPatch(caqh({
      billing: { name: 'B', address_1: '77 Billing Way', address_2: '', city: 'Billtown', state: 'TX', zip: '79100' },
    })));
    expect(plan.conflicts).toEqual([]);
    expect(plan.updates.billing_address_same).toBe('No');
  });
});

describe('helpers', () => {
  it('copies the service address when "same as service" is ticked', () => {
    const l = applySameAsService({
      ...blankLocation('L1'), service_address_1: '1 Sample Rd', service_address_2: 'Ste 2', service_city: 'Sampleburg',
      service_state: 'TX', service_zip: '79990', billing_address_same: 'Yes', correspondence_address_same: 'Yes',
    });
    expect(l).toMatchObject({
      billing_address_1: '1 Sample Rd', billing_city: 'Sampleburg', billing_state: 'TX', billing_zip: '79990',
      correspondence_address_1: '1 Sample Rd, Ste 2', correspondence_city: 'Sampleburg', correspondence_zip: '79990',
    });
    const off = applySameAsService({ ...l, billing_address_same: 'No', correspondence_address_same: 'No', billing_address_1: 'X' });
    expect(off.billing_address_1).toBe('X');
  });

  it('fills blank office hours and new-patient answer on the assignment only', () => {
    expect(assignmentPatch(blankAssignment('P', 'L'), caqh())).toEqual({ office_hours: 'Mon 8:00 AM-5:00 PM', accepting_new_patients: 'Yes' });
    expect(assignmentPatch({ ...blankAssignment('P', 'L'), office_hours: 'Mine', accepting_new_patients: 'No' }, caqh())).toEqual({});
  });

  it('matches a saved location by street and ZIP', () => {
    const l = { ...blankLocation('L1'), service_address_1: '1 Sample Road', service_zip: '79990' };
    expect(matchLocation([l], caqh())?.location_id).toBe('L1');
    expect(matchLocation([{ ...l, service_zip: '79991' }], caqh())).toBeUndefined();
  });
});
