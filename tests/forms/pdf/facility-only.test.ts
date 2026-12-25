import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { autoMatch, noMatches, setMatch } from '../../../src/forms/pdf/auto-match';
import { generateFacilityFiles } from '../../../src/forms/pdf/batch';
import { facilityKey, flipSide, worksWithoutProvider, type TwoSided } from '../../../src/forms/pdf/facility-only';
import { inspectPdf } from '../../../src/forms/pdf/pdf';
import { makeSampleForm } from '../../../src/forms/pdf/sample-form';
import { resolveBool, resolveText, SOURCES, type FillContext } from '../../../src/forms/pdf/sources';
import { suggestMapping } from '../../../src/forms/pdf/suggest';
import { loadSampleData } from '../../../src/sample/sample-data';
import { generateSheet, planRows } from '../../../src/forms/sheet/fill';
import { suggestColumns } from '../../../src/forms/sheet/suggest';

const KEYS = new Set(SOURCES.map((s) => s.key));

describe('matching a form for a facility alone', () => {
  it.each([
    ['NPI', 'location.group_npi'], ['Type 2 NPI', 'location.group_npi'], ['Individual NPI', ''], ['Legal Business Name', 'location.group_name'],
    ['Legal name as shown on Tax ID', 'location.group_name'], ['Facility Name', 'location.group_name'], ['DBA Name', 'location.dba_name'],
    ['License Number', 'location.group_license_number'], ['License Expiration Date', 'location.group_license_exp_date'],
    ['Medicaid ID', 'location.group_medicaid_number'], ['PTAN', 'location.group_medicare_number'], ['Policy Number', 'location.group_malpractice_policy_no'],
    ['billingCity', 'location.billing_city'], ['Mailing Address', 'location.correspondence_address_1'], ['Remit To ZIP', 'location.payto_zip'],
    ['Contact Name', 'location.cred.name'], ['Contact Phone', 'location.cred.phone'], ['Hours of Operation', 'location.schedule'],
    ['Authorized Representative Title', 'location.authorized_signer_title'], ['Signature Date', 'today_date'], ['Home Health Agency Name', 'location.group_name'],
    // A person's details, and other parties, are never filled with the facility's own.
    ['Provider Last Name', ''], ['Date of Birth', ''], ['SSN', ''], ['Owner Address', ''], ['Bank Name', ''], ['Signature', ''], ['Date Established', ''],
    ['Location 2 Address', ''], ['Medical Director Phone', ''], ['Specialty', ''],
  ])('%s → %s', (box, key) => {
    expect(facilityKey(box)).toBe(key);
    if (key) expect(KEYS.has(key) && worksWithoutProvider(key)).toBe(true);
  });

  it('never offers provider data, on PDFs or spreadsheets', async () => {
    const r = await inspectPdf(await makeSampleForm());
    if (!r.ok) throw new Error('bad form');
    const pdf = suggestMapping(r.fields, {}, true);
    expect(pdf['Tax ID (TIN)']).toBe('location.ein_tin');
    expect(Object.values(pdf).filter(Boolean).every(worksWithoutProvider)).toBe(true);
    expect(suggestColumns([{ letter: 'A', index: 0, header: '* NPI' }, { letter: 'B', index: 1, header: 'Facility Name' }, { letter: 'C', index: 2, header: '* Last Name' }], {}, true))
      .toEqual({ A: 'location.group_npi', B: 'location.group_name' });
  });

  it('leaves provider boxes blank, without defaults or clean-record answers', () => {
    const c: FillContext = { provider: null, location: null, assignment: null, ssnFull: '', today: '2026-12-23' };
    for (const s of SOURCES.filter((x) => /^(provider|caqh|assignment)\./.test(x.key))) expect(resolveText(s.key, c)).toBe('');
    expect(resolveBool('caqh.q.1=No', c)).toBe(false);
  });
});

describe('switching an open form', () => {
  const fields = ['NPI', 'City', 'Notes'].map((name) => ({ name, type: 'text' as const, options: [] }));
  const rematch = (m: typeof noMatches, f: boolean) => autoMatch(m, (cur) => suggestMapping(fields, cur, f));
  it('matches again for the facility, keeps the provider way, and saves as its own template', () => {
    const matched = setMatch(rematch(noMatches, false), 'Notes', 'provider.degree');
    const d: TwoSided = { template_id: 't1', name: 'Form', facilityOnly: false, ...matched };
    const f = flipSide(d, rematch);
    expect(f).toMatchObject({ template_id: undefined, name: 'Form (facility)', facilityOnly: true, mapping: { NPI: 'location.group_npi', City: 'location.service_city', Notes: '' } });
    const back = flipSide(f, rematch);
    expect(back).toMatchObject({ template_id: 't1', name: 'Form', facilityOnly: false, mapping: matched.mapping });
    expect(flipSide(back, rematch).name).toBe('Form (facility)');
  });
});

describe('making the files', () => {
  beforeEach(async () => {
    lock();
    await db.delete();
    await db.open();
    await setupPasscode('long enough');
    await loadSampleData();
  });

  it('makes one PDF per facility, named for it, even when a provider box is mapped', async () => {
    const [a, b] = await db.locations.toArray();
    const files = await generateFacilityFiles({
      template_id: 't', name: 'Group App', file_name: 'x.pdf', pdf_bytes: await makeSampleForm(), created_at: '', updated_at: '',
      mapping: { 'Group NPI': 'location.group_npi', 'Provider Last Name': 'provider.legal_last_name', SSN: 'provider.ssn_full' },
    }, { locationIds: [a.location_id, b.location_id], flatten: false, today: '2026-12-23' });
    expect(files).toHaveLength(2);
    expect(new Set(files.map((f) => f.name)).size).toBe(2);
    expect(files[0].name).toMatch(/^SAMPLE-.*_Group-App_12-23-2026\.pdf$/);
    const form = (await PDFDocument.load(files[0].bytes)).getForm();
    expect(form.getTextField('Group NPI').getText()).toBe(a.group_npi);
    expect(form.getTextField('Provider Last Name').getText() ?? '').toBe('');
    expect(form.getTextField('SSN').getText() ?? '').toBe('');
  });

  it('writes one spreadsheet row per facility', async () => {
    const [a, b] = await db.locations.toArray();
    const run = { providerIds: ['sample-prov-1'], locationIds: [a.location_id, b.location_id], facilityOnly: true, today: '2026-12-23' };
    expect((await planRows('provider_location', run)).rows.map((r) => [r.provider, r.location?.location_id])).toEqual([[null, a.location_id], [null, b.location_id]]);
    const out = await generateSheet({
      template_id: 't', name: 'Groups', file_name: 'g.csv', kind: 'csv', file_bytes: new TextEncoder().encode('NPI,Last Name\n'), sheet_name: '',
      header_row: 1, first_data_row: 2, row_mode: 'provider', fill_for: 'facility', mapping: { A: 'location.group_npi', B: 'provider.legal_last_name' }, created_at: '', updated_at: '',
    }, run);
    expect(out.rows).toBe(2);
    expect((await out.blob.text()).trim().split(/\r?\n/)).toEqual(['NPI,Last Name', `${a.group_npi},`, `${b.group_npi},`]);
  });
});
