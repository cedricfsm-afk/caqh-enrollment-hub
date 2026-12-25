import { describe, expect, it } from 'vitest';
import { inspectPdf } from '../../../src/forms/pdf/pdf';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { normalize, suggestMapping } from '../../../src/forms/pdf/suggest';

describe('suggestMapping', () => {
  it('matches the sample form fields', async () => {
    const r = await inspectPdf(await makeSampleForm());
    if (!r.ok) throw new Error('sample form not fillable');
    const m = suggestMapping(r.fields);
    expect(m).toMatchObject({
      'Provider Last Name': 'provider.legal_last_name', 'Provider First Name': 'provider.legal_first_name',
      'Middle Initial': 'provider.middle_name', Degree: 'provider.degree', 'Date of Birth': 'provider.dob',
      'Individual NPI': 'provider.individual_npi', 'CAQH ID': 'provider.caqh_id',
      'State License Number': 'provider.primary_license_number', 'License Expiration Date': 'provider.primary_license_exp',
      'DEA Number': 'provider.dea_number', 'Group Name': 'location.group_name', 'Group NPI': 'location.group_npi',
      'Tax ID (TIN)': 'location.ein_tin', 'Practice Address': 'location.service_address_1', City: 'location.service_city',
      State: 'location.service_state', ZIP: 'location.service_zip', Phone: 'location.service_phone',
      'Office Hours': 'assignment.office_hours', 'Signature Date': 'today_date', Gender: 'provider.gender',
      'Accepting New Patients': 'assignment.accepting_new_patients',
    });
  });

  it('never auto-maps the full SSN and keeps existing choices', () => {
    const fields = [{ name: 'SSN', type: 'text' as const, options: [] }, { name: 'npi', type: 'text' as const, options: [] }];
    const m = suggestMapping(fields, { npi: 'location.group_npi' });
    expect(m.SSN).toBeUndefined();
    expect(m.npi).toBe('location.group_npi');
  });

  it('normalizes camelCase and punctuation', () => {
    expect(normalize('providerLastName')).toBe('provider last name');
    expect(normalize('form1[0].Page1.group_NPI')).toBe('form1 0 page1 group npi');
    expect(suggestMapping([{ name: 'form1[0].Page1.group_NPI', type: 'text', options: [] }])).toEqual({ 'form1[0].Page1.group_NPI': 'location.group_npi' });
  });
});
