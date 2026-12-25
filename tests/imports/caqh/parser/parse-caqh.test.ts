// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { extractLines } from '../../../../src/files/extract';
import { parseCaqh } from '../../../../src/imports/caqh/parser/parse-caqh';
import { SAMPLE_A, makeCaqhPdf } from '../../../../scripts/make-sample-caqh';
import { fixture, pdfjs } from './pdf-node';

const parse = async (buf: ArrayBuffer) => parseCaqh(await extractLines(buf, pdfjs));
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe('parseCaqh', () => {
  it('parses sample A fields with confidence parsed', async () => {
    const r = await parse(fixture('caqh_sample_a.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.provider).toMatchObject({
      legal_last_name: 'SAMPLE-Castillo', legal_first_name: 'Marisol', middle_name: 'R', degree: 'MD',
      gender: 'Female', dob: '1981-03-22', individual_npi: '1234567893', caqh_id: '90001234',
      caqh_last_attest_date: '2026-10-01', taxonomy_primary: '207R00000X', primary_license_state: 'TX',
      primary_license_number: 'S12345', primary_license_effective: '2009-07-01',
      primary_license_exp: '2027-08-31', dea_number: 'FC1234563', dea_exp: '2028-05-31',
      malpractice_carrier: 'Sample Mutual Insurance', malpractice_policy_no: 'SMI-7781',
      malpractice_per_claim: '1000000', malpractice_aggregate: '3000000', malpractice_exp: '2027-01-01',
      medical_school: 'Sample State University School of Medicine', graduation_year: '2006',
      board_certified: 'Yes', board_name: 'ABIM', board_cert_exp: '2030-12-31', adverse_action_disclosed: 'No',
      ssn_last4: '1234',
    });
    for (const f of ['individual_npi', 'caqh_id', 'legal_last_name', 'dob', 'primary_license_number',
      'primary_license_exp', 'dea_number', 'malpractice_carrier', 'malpractice_per_claim']) {
      expect(r.confidence[f], f).toBe('parsed');
    }
  });

  it('returns the SSN separately, never on the provider', async () => {
    const r = await parse(fixture('caqh_sample_a.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.ssnPlain).toBe('900771234');
    expect(JSON.stringify(r.provider)).not.toContain('900771234');
    expect(JSON.stringify(r.provider)).not.toContain('900-77-1234');
  });

  it('captures practice locations', async () => {
    const r = await parse(fixture('caqh_sample_a.pdf'));
    if (!r.ok) throw new Error(r.error);
    expect(r.practiceLocations).toHaveLength(2);
    expect(r.practiceLocations[0]).toEqual({
      name: 'SAMPLE Hill Country Internal Medicine', address_1: '500 Sample Rd Ste 100', address_2: '',
      city: 'San Antonio', state: 'TX', zip: '78229', phone: '(210) 555-0300',
    });
  });

  it('marks omitted fields missing', async () => {
    const r = await parse(fixture('caqh_missing_fields.pdf'));
    if (!r.ok) throw new Error(r.error);
    for (const f of ['dob', 'dea_number', 'malpractice_carrier', 'primary_license_exp']) {
      expect(r.confidence[f], f).toBe('missing');
    }
    expect(r.confidence.individual_npi).toBe('parsed');
  });

  it('marks a malformed NPI uncertain', async () => {
    const bad = await makeCaqhPdf({ ...SAMPLE_A, ids: { ...SAMPLE_A.ids, 'NPI Number (Type 1)': '123456789' } });
    const r = await parse(ab(bad));
    if (!r.ok) throw new Error(r.error);
    expect(r.provider.individual_npi).toBe('123456789');
    expect(r.confidence.individual_npi).toBe('uncertain');
  });

  it('rejects scanned and non-CAQH PDFs', async () => {
    for (const f of ['caqh_scanned.pdf', 'not_caqh.pdf']) {
      expect(await parse(fixture(f))).toEqual({ ok: false, error: 'No readable CAQH text found' });
    }
  });
});

describe('parseCaqh section handling', () => {
  it('keeps fields when a section header repeats across a page break', () => {
    const L = (text: string, page = 1) => ({ page, y: 0, text });
    const r = parseCaqh([
      L('Personal Information'), L('Last Name: SAMPLE-Repeat'), L('First Name: Rae'),
      L('Professional IDs'), L('NPI Number (Type 1): 1234567893'),
      L('Professional IDs', 2), L('CAQH Provider ID: 90009999', 2),
      L('Practice Locations', 2), L('Location 1', 2), L('Practice Name: SAMPLE One', 2),
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(r.provider.individual_npi).toBe('1234567893');
    expect(r.provider.caqh_id).toBe('90009999');
    expect(r.provider.legal_last_name).toBe('SAMPLE-Repeat');
  });
});
