// @vitest-environment node
// Synthetic copy of the real CAQH ProView print layout. All values are fake.
import { describe, expect, it } from 'vitest';
import { extractLines } from '../../src/parser/extract';
import { parseCaqh } from '../../src/parser/parse-caqh';
import { PROVIEW_SAMPLE, makeProviewPdf } from '../../scripts/make-sample-caqh';
import { fixture, pdfjs } from './pdf-node';

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const parse = async (buf: ArrayBuffer) => parseCaqh(await extractLines(buf, pdfjs));

describe('parseCaqh on the ProView print layout', () => {
  it('reads provider fields', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.provider).toMatchObject({
      legal_first_name: 'Jordan', legal_last_name: 'SAMPLE-Rivera', middle_name: 'Q', suffix: '',
      gender: 'Female', dob: '1985-04-09', individual_npi: '1234567893', degree: 'MSN',
      caqh_id: '90007777', caqh_last_attest_date: '2026-10-15',
      primary_specialty: 'Nurse Practitioner, Pediatrics', taxonomy_primary: '363LP0200X',
      primary_license_state: 'TX', primary_license_number: 'AP90022',
      primary_license_effective: '2015-03-01', primary_license_exp: '2031-06-30',
      dea_number: 'N/A', dea_exp: '',
      medical_school: 'Sample State University, Health Science Center', graduation_year: '2010',
      board_certified: 'Yes', board_name: 'Sample Pediatric Nursing Board', board_cert_exp: '2030-01-31',
      malpractice_carrier: 'SAMPLE County Hospital District', malpractice_policy_no: 'n/a',
      malpractice_per_claim: '100000', malpractice_aggregate: '300000', malpractice_exp: '2027-12-31',
      adverse_action_disclosed: 'No', ssn_last4: '4321',
    });
    for (const f of ['legal_last_name', 'dob', 'individual_npi', 'caqh_id', 'taxonomy_primary', 'dea_number',
      'dea_exp', 'primary_license_exp', 'malpractice_per_claim', 'board_cert_exp', 'adverse_action_disclosed']) {
      expect(r.confidence[f], f).toBe('parsed');
    }
  });

  it('keeps every active license, main one first, and skips inactive or expired ones', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.licenses).toEqual([
      { state: 'TX', number: 'AP90022', type: 'APN', status: '', issue_date: '2015-03-01', exp_date: '2031-06-30' },
      { state: 'TX', number: '900111', type: 'RN', status: 'Active', issue_date: '', exp_date: '2031-06-30' },
    ]);
    expect(r.confidence.primary_license_number).toBe('parsed');
  });

  it('keeps the latest malpractice policy and the one before it', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.malpracticePolicies).toEqual([
      { carrier: 'SAMPLE County Hospital District', policy_no: 'n/a', per_claim: '100000', aggregate: '300000', effective_date: '2026-01-01', exp_date: '2027-12-31' },
      { carrier: 'SAMPLE Mutual Liability', policy_no: 'SMP-1234567', per_claim: '1000000', aggregate: '3000000', effective_date: '2026-01-01', exp_date: '2027-06-01' },
    ]);
    expect(r.confidence.malpractice_carrier).toBe('parsed');
  });

  it('returns the SSN separately, never on the provider', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.ssnPlain).toBe('900554321');
    expect(JSON.stringify(r.provider)).not.toContain('900554321');
    expect(JSON.stringify(r.provider)).not.toContain('900-55-4321');
  });

  it('reads work history with the gap explanation on the job before the gap', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.workHistory).toEqual([
      { organization: 'SAMPLE Example Pediatrics PA', role: 'Pediatrics', start_date: '2019-07', end_date: 'Present', gap_explanation: '' },
      { organization: "SAMPLE Children's Hospital, PLLC", role: '', start_date: '2010-06', end_date: '2018-08',
        gap_explanation: 'Academic/Training leave (gap 2018-09 to 2019-06)' },
    ]);
  });

  it('reads only active practice locations', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.practiceLocations).toMatchObject([
      { name: 'SAMPLE Example Pediatrics PA', address_1: '100 Sample Rd Ste 200', address_2: '', city: 'Sampleburg', state: 'TX', zip: '79990-1111', phone: '940-555-0100' },
      { name: 'SAMPLE Kids Urgent Care- North', address_1: '22 Example Blvd', address_2: '', city: 'Exampleton', state: 'TX', zip: '79991', phone: '817-555-0101' },
    ]);
    expect(r.practiceLocations).toHaveLength(2);
  });

  it('reads the clinic details of each practice location', async () => {
    const r = await parse(fixture('caqh_proview_sample.pdf'));
    if (!r.ok) throw new Error(r.error);
    const [a, b] = r.practiceLocations.map((l) => l.details);
    expect(a).toEqual({
      office_type: 'Primary Practice', county: 'Sample County', email: 'office@example.test', fax: '210-555-0199',
      correspondence_here: 'Yes',
      mailing: { address_1: 'PO Box 1', address_2: '', city: 'Mailtown', state: 'TX', zip: '79000' },
      group_npi: '1987654328', group_medicaid_number: 'GM900001', group_medicare_number: '',
      w9_name: 'SAMPLE Example Pediatrics PA LLC', group_name: '', tax_id: '900000001', tax_id_type: 'Group',
      phone_24_7: 'No', phone_coverage_type: 'Answering Service', handicap_accessible: 'Yes', accepting_new_patients: 'Yes',
      office_hours: 'Mon 8:00 AM-5:00 PM; Tue 8:00 AM-12:00 PM',
      office_manager: { name: 'Pat Example', phone: '210-555-0150', fax: '210-555-0151', email: 'pat@example.test' },
      billing: { name: 'Bill Sample', address_1: '77 Billing Way', address_2: 'Ste 5', city: 'Billtown', state: 'TX', zip: '79100' },
      payee: null, check_payable_to: 'SAMPLE Example Pediatrics PA',
    });
    expect(b?.billing).toBeNull();
    expect(b?.office_manager.name).toBe('Pat Example');
  });

  it('never keeps an individual Tax ID (it can be an SSN)', async () => {
    const rows = PROVIEW_SAMPLE.rows.map((row) => ('r' in row && row.r[0][0] === 'Tax ID :'
      ? { r: [['Tax ID :', '900554321'], ['Type of Tax ID :', 'Individual']] as Array<[string, string]> } : row));
    const r = await parse(ab(await makeProviewPdf({ ...PROVIEW_SAMPLE, rows })));
    if (!r.ok) throw new Error(r.error);
    expect(r.practiceLocations[0].details).toMatchObject({ tax_id: '', tax_id_type: 'Individual' });
  });

  it('reports a Yes disclosure answer and a held DEA', async () => {
    const rows = PROVIEW_SAMPLE.rows.map((row) => {
      if ('q' in row && row.q.startsWith('2.')) return { ...row, a: 'Yes' };
      if ('r' in row && row.r[0][0].startsWith('Do you have a DEA')) {
        return { r: [['Do you have a DEA Registration\nCertificate?', 'Yes'], ['DEA Number :', 'FC1234563']] as Array<[string, string]> };
      }
      if ('r' in row && row.r[0][0].startsWith('Reason For Not')) return { r: [['Expiration Date :', '05/31/2028']] as Array<[string, string]> };
      return row;
    });
    const r = await parse(ab(await makeProviewPdf({ ...PROVIEW_SAMPLE, rows })));
    if (!r.ok) throw new Error(r.error);
    expect(r.provider.adverse_action_disclosed).toBe('Yes');
    expect(r.provider.dea_number).toBe('FC1234563');
    expect(r.provider.dea_exp).toBe('2028-05-31');
  });

  it('marks fields missing when their labels are absent', async () => {
    const rows = PROVIEW_SAMPLE.rows.filter((row) => !('r' in row && /^(Birth Date|Social Security)/.test(row.r[0][0])));
    const r = await parse(ab(await makeProviewPdf({ ...PROVIEW_SAMPLE, rows })));
    if (!r.ok) throw new Error(r.error);
    expect(r.confidence.dob).toBe('missing');
    expect(r.confidence.ssn).toBe('missing');
    expect(r.ssnPlain).toBeUndefined();
  });
});
