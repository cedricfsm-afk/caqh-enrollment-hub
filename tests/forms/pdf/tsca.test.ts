// @vitest-environment node
// TSCA = the blank Texas Standardized Credentialing Application (public TDI form, no personal data).
// Provider data comes from the synthetic ProView sample; every value is fake.
import { readFileSync } from 'node:fs';
import { PDFCheckBox, PDFDocument, PDFRadioGroup, PDFTextField } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { blankAssignment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Provider } from '../../../src/core/model/types';
import { extractLines } from '../../../src/files/extract';
import { parseCaqh } from '../../../src/imports/caqh/parser/parse-caqh';
import { jobsInFormOrder, matchCaqhLocation, month, parseHours } from '../../../src/forms/pdf/caqh-sources';
import { fillPdf, inspectPdf, type PdfFieldInfo } from '../../../src/forms/pdf/pdf';
import { isTsca, tscaMapping } from '../../../src/forms/pdf/presets/tsca';
import { TSCA_MAPPING } from '../../../src/forms/pdf/presets/tsca-map';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { resolveBool, sourceByKey, SSN_FULL, splitKey, type FillContext } from '../../../src/forms/pdf/sources';
import { suggestMapping } from '../../../src/forms/pdf/suggest';
import { applySameAsService, locationPatch } from '../../../src/imports/caqh/caqh-fill';
import { fixture, pdfjs } from '../../imports/caqh/parser/pdf-node';

const tsca = () => new Uint8Array(readFileSync(new URL('../../fixtures/tsca_blank.pdf', import.meta.url)));
async function fields(): Promise<PdfFieldInfo[]> {
  const r = await inspectPdf(tsca());
  if (!r.ok) throw new Error(r.reason);
  return r.fields;
}

async function sampleProvider(): Promise<Provider> {
  const r = parseCaqh(await extractLines(fixture('caqh_proview_sample.pdf'), pdfjs));
  if (!r.ok) throw new Error(r.error);
  return {
    ...blankProvider('p'), ...r.provider, caqh_practice_locations: r.practiceLocations, licenses: r.licenses,
    malpractice_policies: r.malpracticePolicies, caqh_profile: r.profile,
    work_history: r.workHistory.map((w, i) => ({ ...w, id: `w${i}` })),
  } as Provider;
}

describe('TSCA preset', () => {
  it('recognizes the TSCA and no other form', async () => {
    expect(isTsca(await fields())).toBe(true);
    const sample = await inspectPdf(await makeSampleForm());
    expect(sample.ok && isTsca(sample.fields)).toBe(false);
  });

  it('maps only fields the form has, to sources the app knows', async () => {
    const names = new Set((await fields()).map((f) => f.name));
    for (const [field, key] of Object.entries(TSCA_MAPPING)) {
      expect(names.has(field), field).toBe(true);
      expect(sourceByKey(key), key).toBeDefined();
    }
    expect(Object.keys(TSCA_MAPPING).length).toBeGreaterThan(350);
  });

  it('auto-suggest uses the preset, skips name guessing, and never maps the SSN', async () => {
    const fs = await fields();
    const m = suggestMapping(fs);
    expect(m).toEqual({ ...tscaMapping(fs) });
    expect(m['SOCIAL SECURITY NUMBER_1']).toBeUndefined();
    expect(Object.values(m).some((v) => splitKey(v).base === SSN_FULL)).toBe(false);
    // A document checklist box is not a provider field.
    expect(m['Copy of DEA or state DPS Controlled Substances Registration Certificate']).toBeUndefined();
  });

  it('fills the form from CAQH data', async () => {
    const provider = await sampleProvider();
    const cl = provider.caqh_practice_locations[0];
    const location = applySameAsService({ ...blankLocation('l'), ...locationPatch(cl) } as never);
    const assignment = { ...blankAssignment('p', 'l'), is_primary_location: true, office_hours: cl.details?.office_hours ?? '', accepting_new_patients: 'Yes' as const };
    const ctx: FillContext = { provider, location, assignment, caqhLocation: matchCaqhLocation(provider, location), ssnFull: '', today: '2026-12-21' };
    const fs = await fields();
    const out = await PDFDocument.load(await fillPdf(tsca(), suggestMapping(fs), ctx, false));
    const form = out.getForm();
    const text = (n: string) => form.getTextField(n).getText() ?? '';
    const box = (n: string) => form.getCheckBox(n).isChecked();
    const radio = (n: string) => form.getRadioGroup(n).getSelected();

    expect(text('LAST NAME_1')).toBe('SAMPLE-Rivera');
    expect(text('FIRST NAME_1')).toBe('Jordan');
    expect(text('TYPE OF PROFESSIONAL')).toBe('Advanced Practice Nurse');
    expect(text('HOME MAILING ADDRESS_1')).toBe('1 Fake Home Ln');
    expect(text('POSTAL CODE_1')).toBe('79001');
    expect(text('CORRESPONDENCE ADDRESS_1')).toBe('PO Box 77');
    expect(text('DATE OF BIRTH MMDDYYYY_2')).toBe('04-09-1985');
    expect(text('PLACE OF BIRTH_2')).toBe('Sampleville, TX');
    expect(text('CITIZENSHIP_2')).toBe('US');
    expect(box('Female_1')).toBe(true);
    expect(box('Male_1')).toBe(false);
    expect(text('SOCIAL SECURITY NUMBER_1')).toBe('');
    expect(text('ATTENDANCE DATES (MM/YYYY TO MMYYYY_3')).toBe('08/2008 to 05/2010');
    expect(text('LICENSE NUMBER')).toBe('AP90022');
    expect(text('LICENSE NUMBER_2')).toBe('900111');
    expect(text('ORIGINAL DATE OF ISSUE (MM/DD/YYYY)')).toBe('03-01-2015');
    expect(radio('Do you currently practice in this state?_100')).toBe('Yes');
    expect(text('NATIONAL PROVIDER IDENTIFIER WHEN AVAILABLE_6')).toBe('1234567893');
    expect(box('EDUCATIONAL COUNCIL FOR FOREIGN MEDICAL GRADUATES (ECFMG) N/A_25')).toBe(true);
    expect(box('BOARD CERTIFIED? Yes')).toBe(true);
    expect(text('INITIAL CERTIFICATION DATE (MM/YYYY)')).toBe('06/2011');
    expect(text('EXPIRATION DATE, IF APPLICABLE (MM/YYYY)')).toBe('01/2030');
    expect(box('DO YOU WISH TO BE LISTED IN THE DIRECTORY UNDER THIS SPECIALTY HMO Yes_30')).toBe(true);
    expect(box('DO YOU WISH TO BE LISTED IN THE DIRECTORY UNDER THIS SPECIALTY? POS No_34')).toBe(true);
    expect(text('CURRENT PRACTICE/EMPLOYER NAME')).toBe('SAMPLE Example Pediatrics PA');
    expect(text('START DATE/END DATE (MM/YYYY TO MM/YYYY)')).toBe('07/2019 to Present');
    expect(text('PREVIOUS PRACTICE/EMPLOYER NAME')).toBe("SAMPLE Children's Hospital, PLLC");
    expect(text('REASON FOR DISCONTINUANCE')).toBe('new career');
    expect(text('Gap explanation')).toBe('Academic/Training leave');
    expect(radio('DO YOU HAVE HOSPITAL PRIVILEGES?_100')).toBe('No');
    expect(text('1 NAMETITLE')).toBe('Pat Reference, Nurse Practitioner');
    expect(text('NAME OF CURRENT MALPRACTICE INSURANCE CARRIER OR SELF-INSURED ENTITY')).toBe('SAMPLE County Hospital District');
    expect(text('EXPIRATION DATE MMDDYYYY_16')).toBe('12-31-2027');
    expect(text('AMOUNT OF COVERAGE PER OCCURRENCE_16')).toBe('$100,000');
    expect(text('TAX ID NUMBER_19')).toBe('900000001');
    expect(text('CREDENTIALING CONTACT_19')).toBe('Cred Contact');
    expect(text('Morning_1.0_3')).toBe('8:00 AM-12:00 PM');
    expect(text('Afternoon_1.0')).toBe('12:00 PM-5:00 PM');
    expect(text('Number of hours_1.0')).toBe('9');
    expect(box('Wednesday_3')).toBe(true); // no hours that day
    expect(box('Answering Service')).toBe(true);
    expect(box('all new patients')).toBe(true);
    expect(radio('Have you ever received a reprimand or been fined by any state licensing board?')).toBe('No');
    expect(text('NAME PLEASE PRINT OR TYPE')).toBe('Jordan Q SAMPLE-Rivera, MSN');
    expect(text('DATE (MM/DD/ YYYY)')).toBe('12-21-2026');

    // Sanity: a good share of the form is filled.
    let filled = 0;
    for (const f of form.getFields()) {
      if (f instanceof PDFTextField ? f.getText() : f instanceof PDFCheckBox ? f.isChecked() : f instanceof PDFRadioGroup ? f.getSelected() : false) filled++;
    }
    expect(filled).toBeGreaterThan(120);
  });
});

describe('CAQH sources', () => {
  it('splits office hours into morning / afternoon / evening', () => {
    const h = parseHours('Mon 7:30 AM-7:00 PM; Tue 1:00 PM-5:00 PM');
    expect(h.get(0)).toEqual([450, 1140]);
    expect(h.get(1)).toEqual([780, 1020]);
    expect(h.has(2)).toBe(false);
  });

  it('lists the current job at the chosen location first, then other current jobs, then past ones', () => {
    const w = (organization: string, start_date: string, end_date: string) => ({ id: organization, organization, role: '', start_date, end_date, gap_explanation: '' });
    const jobs = [w('Old', '2010-01', '2015-01'), w('Here', '2020-01', 'Present'), w('Newer', '2024-01', 'Present'), w('Older', '2005-01', '2009-12')];
    expect(jobsInFormOrder(jobs).map((j) => j.organization)).toEqual(['Newer', 'Here', 'Old', 'Older']);
    expect(jobsInFormOrder(jobs, { names: ['here'], street: '' }).map((j) => j.organization)).toEqual(['Here', 'Newer', 'Old', 'Older']);
    expect(month('2019-07')).toBe('07/2019');
  });

  it('ticks a "=Value" box only when the source matches', () => {
    const ctx: FillContext = { provider: { ...blankProvider('p'), gender: 'Male' }, location: null, assignment: null, ssnFull: '', today: '2026-01-01' };
    expect(resolveBool('provider.gender=Female', ctx)).toBe(false);
    expect(resolveBool('provider.gender=Male', ctx)).toBe(true);
    expect(resolveBool('provider.gender=female|male', ctx)).toBe(true);
    expect(resolveBool('provider.board_certified=No', ctx)).toBe(false); // blank never matches
  });
});
