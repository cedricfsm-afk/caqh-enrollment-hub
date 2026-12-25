import { describe, expect, it } from 'vitest';
import { SSN_FULL } from '../../../src/forms/pdf/sources';
import { suggestColumns } from '../../../src/forms/sheet/suggest';
import { colLetter } from '../../../src/files/xlsx';

const cols = (hs: string[]) => hs.map((header, i) => ({ letter: colLetter(i), index: i, header }));
const run = (hs: string[]) => Object.values(suggestColumns(cols(hs)));
const one = (h: string) => suggestColumns(cols([h])).A ?? '';

describe('suggestColumns', () => {
  it('maps a horizontal physician roster', () => {
    const hs = ['Last Name', 'First Name', 'MI', 'DOB', 'Gender', 'Professional Suffix', 'CAQH Provider ID', 'Practice Name',
      'Group Tax ID', 'Taxonomy Code', 'Address', 'City', 'State', 'Zip Code', 'Phone', 'Location Designation Primary or Secondary',
      'Group NPI', 'Individual NPI', 'Provider Medicare Number', 'Provider Medicaid Number', 'Credentialing Contact',
      'Credentialing Email Address', 'Notification Street Address', 'Notification Zip Code', 'Notes'];
    const m = suggestColumns(cols(hs));
    expect(hs.map((h, i) => [h, m[colLetter(i)] ?? ''])).toEqual([
      ['Last Name', 'provider.legal_last_name'], ['First Name', 'provider.legal_first_name'], ['MI', 'provider.middle_initial'],
      ['DOB', 'provider.dob'], ['Gender', 'provider.gender'], ['Professional Suffix', 'provider.degree'],
      ['CAQH Provider ID', 'provider.caqh_id'], ['Practice Name', 'location.group_name'], ['Group Tax ID', 'location.ein_tin'],
      ['Taxonomy Code', 'provider.taxonomy_primary'], ['Address', 'location.service_address_1'], ['City', 'location.service_city'],
      ['State', 'location.service_state'], ['Zip Code', 'location.service_zip'], ['Phone', 'location.service_phone'],
      ['Location Designation Primary or Secondary', 'assignment.location_designation'], ['Group NPI', 'location.group_npi'],
      ['Individual NPI', 'provider.individual_npi'], ['Provider Medicare Number', 'provider.ptan_medicare'],
      ['Provider Medicaid Number', 'provider.medicaid_id'], ['Credentialing Contact', 'location.cred.name'],
      ['Credentialing Email Address', 'location.office_manager_email'], ['Notification Street Address', 'location.correspondence_address_1'],
      ['Notification Zip Code', 'location.correspondence_zip'], ['Notes', ''],
    ]);
  });

  it('handles starred, question-style headers', () => {
    expect(one('* Type 1 NPI #')).toBe('provider.individual_npi');
    expect(one('* Group - Type 2 NPI')).toBe('location.group_npi');
    expect(one('* License #')).toBe('provider.primary_license_number');
    expect(one('* Zipcode  (5 or 9 Digits)')).toBe('location.service_zip');
    expect(one("* Is this the provider's Primary Location? (Y/N)")).toBe('assignment.is_primary_location');
    expect(one('* Applying as Primary Care Physician/Provider (Y / N)')).toBe('provider.is_pcp');
    expect(one('Is this Location Accepting New Patients (Y / N)')).toBe('assignment.accepting_new_patients');
    expect(one('*Contracting Contact Job Title/Position')).toBe('location.cred.title');
    expect(one('Contracting Contact Email')).toBe('location.cred.email');
    expect(one('Provider Ethnicity')).toBe('provider.ethnicity');
    expect(one('Correspondence Address Telephone Number')).toBe('');
    expect(one('**Telemedicine: Scheduling Telephone Number')).toBe('');
    expect(one('*Hospital Privileges-1 (Hospital Name)')).toBe('provider.hospital_affiliation');
    expect(one('Hospital Privileges-2 (Hospital Name)')).toBe('');
    expect(one('**If Yes, list Languages')).toBe('');
  });

  it('only gives Y/N and question columns a yes/no source', () => {
    expect(one('*Has the provider attested with Medicaid?  (Y/N)')).toBe('');
    expect(one('Hospital/Facility Name or NPI (if Yes to Hospital / Facility Based)')).toBe('');
  });

  it('never suggests the full SSN and keeps existing choices', () => {
    expect(run(['* Social Security Number', 'SSN', 'Provider SSN'])).not.toContain(SSN_FULL);
    expect(one('SSN')).toBe('');
    expect(suggestColumns(cols(['Last Name']), { A: 'provider.legal_first_name' }).A).toBe('provider.legal_first_name');
  });
});
