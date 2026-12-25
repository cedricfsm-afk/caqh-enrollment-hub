// @vitest-environment node
// Synthetic copy of CAQH's "Provider Application" form (Std. App. v6.0). All values are fake.
import { describe, expect, it } from 'vitest';
import { extractLines } from '../../../../src/files/extract';
import { parseCaqh } from '../../../../src/imports/caqh/parser/parse-caqh';
import { STD_APP_SAMPLE, makeStdAppPdf, type FormCell, type FormPage } from '../../../../scripts/make-sample-caqh';
import { fixture, pdfjs } from './pdf-node';

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const parse = async (buf: ArrayBuffer) => {
  const r = parseCaqh(await extractLines(buf, pdfjs));
  if (!r.ok) throw new Error(r.error);
  return r;
};
const sample = () => parse(fixture('caqh_std_app_sample.pdf'));
/** The sample with some cells changed (return null to drop a cell). */
const edited = (fn: (c: FormCell, page: number) => FormCell | null) => makeStdAppPdf(STD_APP_SAMPLE.map((p, i): FormPage =>
  ({ ...p, cells: p.cells.map((c) => fn(c, i)).filter((c): c is FormCell => !!c) }))).then((u) => parse(ab(u)));

describe('parseCaqh on the CAQH Provider Application form', () => {
  it('reads provider fields', async () => {
    const r = await sample();
    expect(r.provider).toMatchObject({
      legal_first_name: 'Casey', legal_last_name: 'SAMPLE-Molar', middle_name: 'Quinn', suffix: 'III', degree: 'DDS',
      gender: 'Female', dob: '1975-04-09', individual_npi: '1234567893', caqh_id: '90008888', caqh_last_attest_date: '2026-10-15',
      primary_specialty: 'Dentist, General Practice', board_certified: 'No', board_name: '',
      primary_license_state: 'NY', primary_license_number: '099001', primary_license_effective: '2003-07-14', primary_license_exp: '2031-11-30',
      dea_number: 'FC1234563', dea_state: 'NY', dea_exp: '2031-07-31',
      medical_school: 'Sample State University School of Dentistry', graduation_year: '2000', residency_completion_year: '2002',
      malpractice_carrier: 'SAMPLE Dental Insurers', malpractice_policy_no: 'SDI-0001', malpractice_per_claim: '1100000',
      malpractice_aggregate: '3000000', malpractice_exp: '2027-05-15', adverse_action_disclosed: 'No', ssn_last4: '4321',
    });
    expect(Object.entries(r.confidence).filter(([, c]) => c !== 'parsed').map(([f]) => f)).toEqual(['taxonomy_primary']); // the form has no taxonomy
  });

  it('returns the SSN separately, never on the provider, profile or locations', async () => {
    const { ssnPlain, ...rest } = await sample();
    expect(ssnPlain).toBe('900664321');
    expect(JSON.stringify(rest)).not.toMatch(/900-?66-?4321/);
  });

  it('keeps active licenses only', async () => {
    expect((await sample()).licenses).toEqual([
      { state: 'NY', number: '099001', type: 'DDS', status: 'Active', issue_date: '2003-07-14', exp_date: '2031-11-30', practicing: 'Yes' },
    ]);
  });

  it('keeps the latest malpractice policy and the one before it, from the main and supplemental pages', async () => {
    const r = await sample();
    expect(r.malpracticePolicies).toMatchObject([
      { carrier: 'SAMPLE Dental Insurers', policy_no: 'SDI-0001', per_claim: '1100000', effective_date: '2026-05-15', exp_date: '2027-05-15', address_1: '2 Insurance Way', city: 'Coverville', state: 'IA', zip: '50999', self_insured: 'Yes' },
      { carrier: 'SAMPLE Mutual Liability', policy_no: 'SMP-1234567', per_claim: '1000000', aggregate: '3000000', exp_date: '2027-03-01', zip: '', self_insured: 'No' },
    ]);
    expect(r.malpracticePolicies).toHaveLength(2);
  });

  it('reads the primary and supplemental practice locations', async () => {
    const r = await sample();
    expect(r.practiceLocations).toHaveLength(2);
    expect(r.practiceLocations[0]).toEqual({
      name: 'SAMPLE Smile Studio', address_1: '100 Sample Rd', address_2: 'Ste 200', city: 'Sampleburg', state: 'NY', zip: '14999-1111', phone: '716-555-0100',
      details: {
        office_type: 'Primary Practice', county: '', email: 'office@example.test', fax: '716-555-0101', correspondence_here: '', mailing: null,
        group_npi: '', group_medicaid_number: '', group_medicare_number: '', w9_name: 'SAMPLE Dental Group PC', group_name: '',
        tax_id: '90-0000001', tax_id_type: 'Group', phone_24_7: '', phone_coverage_type: '', handicap_accessible: 'No', accepting_new_patients: 'Yes',
        office_hours: 'Mon 8:00 AM-6:00 PM; Thu 9:30 AM-1:00 PM; Fri 8:00 AM-12:00 PM', practicing_here: 'Yes',
        office_manager: { name: 'Pat Example', phone: '716-555-0150', fax: '716-555-0151', email: 'pat@example.test' },
        billing: { name: 'Bill Sample', address_1: '77 Billing Way', address_2: '', city: 'Billtown', state: 'NY', zip: '14998' },
        payee: null, check_payable_to: 'SAMPLE Dental Group PC',
      },
    });
    expect(r.practiceLocations[1]).toMatchObject({
      name: 'SAMPLE Lakeside Dental', address_1: '22 Example Blvd', city: 'Exampleton', phone: '716-555-0200',
      details: { office_type: '', practicing_here: 'No', accepting_new_patients: 'No', handicap_accessible: 'Yes', office_hours: '', billing: null, tax_id_type: 'Individual', office_manager: { name: 'Lee Second' } },
    });
  });

  it('never keeps a Tax ID marked individual (it can be an SSN)', async () => {
    const r = await edited((c) => (c[0] === 267 && c[1] === 438 ? [267, 438, '900-66-4321', 'value'] : c));
    expect(r.practiceLocations.map((l) => l.details?.tax_id)).toEqual(['', '']);
  });

  it('reads work history across page breaks, with the gap on the job before it', async () => {
    expect((await sample()).workHistory).toEqual([
      { organization: 'SAMPLE Dental Group PC', role: '', start_date: '2020-09', end_date: 'Present', gap_explanation: '',
        address_1: '100 Sample Rd', address_2: '', city: 'Sampleburg', state: 'NY', zip: '14999', phone: '716-555-0100', fax: '', reason_left: '' },
      { organization: 'SAMPLE Family Dental', role: '', start_date: '2010-01', end_date: '2020-01', gap_explanation: 'Family leave (gap 2020-01 to 2020-09)',
        address_1: '5 Old Rd', address_2: '', city: 'Oldtown', state: 'NY', zip: '14994', phone: '716-555-0300', fax: '', reason_left: 'Moved to another practice' },
      { organization: 'SAMPLE First Dental', role: '', start_date: '2004-10', end_date: '2009-12', gap_explanation: '',
        address_1: 'Unknown', address_2: '', city: 'Firsttown', state: 'OH', zip: '44998', phone: '', fax: '', reason_left: 'Closed' },
    ]);
  });

  it('reads the extra details long forms need, but not the disclosure answers (this form numbers them differently)', async () => {
    expect((await sample()).profile).toMatchObject({
      provider_type: 'DDS', graduate_type: 'US/Canada Graduate', other_names: 'No',
      home: { address_1: '1 Fake Home Ln', city: 'Hometown', state: 'NY', zip: '14996' }, home_phone: '716-555-0111', email: 'casey@example.test', birth_city: 'Sampleville',
      dea_have: 'Yes', dea_issue_date: '2018-08-03', cds: null, medicare_participating: 'No', medicaid_participating: 'Yes', medicaid_number: 'MCD9001',
      education: [{ school: 'Sample State University School of Dentistry', address_1: '1 University Ave', city: 'Collegetown', state: 'NY', zip: '14995', degree: 'DDS', start: '1996-08', end: '2000-05', completed: 'Yes' }],
      directory: { hmo: 'Yes', ppo: '', pos: '' }, hospital_admitting: 'No', hospitals: [],
      gaps: [{ start: '2020-01', end: '2020-09', explanation: 'Family leave' }],
      references: [{ name: 'Robin Reference', address_1: '5 Ref Rd', city: 'Reftown', state: 'OH', zip: '44999', phone: '440-555-0120' }],
      credentialing_contacts: [{ name: 'Cred Contact', address_1: '9 Cred Dr', city: 'Credtown', state: 'IL', zip: '62999', phone: '217-555-0130', fax: '217-555-0131', email: 'cred@example.test', primary: 'Yes' }],
      disclosures: {},
    });
  });

  it('reports a Yes disclosure answer', async () => {
    const page = STD_APP_SAMPLE.findIndex((p) => p.cells.some((c) => c[2] === 'Section 8'));
    const r = await edited((c, i) => (i === page && c[2] === 'X' && c[1] === 627 ? [121, 627, 'X', 'value'] : c));
    expect(r.provider.adverse_action_disclosed).toBe('Yes');
  });

  it('marks blank answers missing instead of borrowing a neighbour', async () => {
    const r = await edited((c, i) => ((i === 0 && ['04/09/1975', '900-66-4321'].includes(c[2])) || (i === 1 && c[2] === 'FC1234563') ? null : c));
    expect(r.provider).toMatchObject({ dob: '', dea_number: '' });
    expect(r.confidence).toMatchObject({ dob: 'missing', ssn: 'missing', dea_number: 'missing' });
    expect(r.ssnPlain).toBeUndefined();
  });
});
