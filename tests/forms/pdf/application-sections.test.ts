// @vitest-environment node
// A made-up provider with no CAQH profile, typed in by hand, on the blank public TSCA.
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { adverseAction, answeredCount, EXPLAIN_LINES, explainLines, QUESTION_NOS, unexplained } from '../../../src/core/model/disclosures';
import { blankCaqhProfile, blankProvider } from '../../../src/core/model/factories';
import { keepTyped, mergeProfiles } from '../../../src/core/model/caqh-profile';
import { fmtMonth, parseMonth } from '../../../src/core/model/dates';
import type { CaqhProfile, Provider, YesNo } from '../../../src/core/model/types';
import { fillPdf, inspectPdf } from '../../../src/forms/pdf/pdf';
import { suggestMapping } from '../../../src/forms/pdf/suggest';
import type { FillContext } from '../../../src/forms/pdf/sources';

const tsca = () => new Uint8Array(readFileSync(new URL('../../fixtures/tsca_blank.pdf', import.meta.url)));
const at = { address_1: '1 Example Way', address_2: '', city: 'Sampleton', state: 'OH', zip: '43001' };
const school = (name: string, manual = true) => ({ ...at, school: name, degree: 'MD', start: '2001-08', end: '2005-05', graduation_date: '', completed: 'Yes' as const, manual });
const train = (i: number, kind: 'Internship' | 'Residency' | 'Fellowship') => ({ ...at, kind, institution: `SAMPLE Program ${i}`, specialty: `Spec ${i}`, start: '2005-07', end: '2008-06', completed: 'Yes' as const, director: `Dir ${i}`, current_director: '' });
const ref = (name: string, manual = true) => ({ ...at, name, title: 'MD', phone: '555-0100', fax: '', email: `${name}@sample.invalid`, manual });
const answers = (yes: string[]) => Object.fromEntries(QUESTION_NOS.map((n) => [n, yes.includes(n) ? 'Yes' : 'No'])) as Record<string, YesNo>;
const typed = (): CaqhProfile => ({
  ...blankCaqhProfile(), education: Array.from({ length: 8 }, (_, i) => school(`SAMPLE School ${i}`)),
  training: Array.from({ length: 7 }, (_, i) => train(i, i ? 'Fellowship' : 'Residency')), references: ['A', 'B', 'C'].map((x) => ref(`Ref ${x}`)),
  disclosures: answers(['2', '16']), disclosure_notes: { 2: `Fined in 2015. ${'Paid and closed. '.repeat(12)}`, 5: 'left over from a changed answer' },
});

describe('typed-in sections on the TSCA', () => {
  it('fills schools, training, references, answers and explanations', async () => {
    const provider: Provider = { ...blankProvider('p'), legal_last_name: 'SAMPLE-Hand', no_caqh: true, caqh_profile: typed() };
    const ctx: FillContext = { provider, location: null, assignment: null, ssnFull: '', today: '2026-12-23' };
    const r = await inspectPdf(tsca());
    if (!r.ok) throw new Error(r.reason);
    const form = (await PDFDocument.load(await fillPdf(tsca(), suggestMapping(r.fields), ctx, false))).getForm();
    const text = (n: string) => form.getTextField(n).getText() ?? '';
    const box = (n: string) => form.getCheckBox(n).isChecked();
    expect(text('PROFESSIONAL DEGREE MEDICAL DENTAL CHIROPRACTIC ETC Issuing Institution:')).toBe('SAMPLE School 0');
    expect(text('OTHER PROFESSIONAL DEGREE Issuing Institution_7')).toBe('SAMPLE School 7');
    expect(box('Residency_6')).toBe(true);
    expect(box('Internship_5')).toBe(false);
    expect(['INSTITUTION', 'INSTITUTION_2', 'INSTITUTION_3', 'INSTITUTION_4', 'INSTITUTION_5', 'INSTITUTION_6', 'INSTITUTION_7'].map(text)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `SAMPLE Program ${i}`));
    expect(text('ATTENDANCE DATES (MMYYYY TO MMYYYY)_4')).toBe('07/2005 to 06/2008');
    expect(box('Please check this box and complete and submit Attachment B if you received additional postgraduate training')).toBe(true);
    expect(text('3 NAMETITLE')).toBe('Ref C, MD');
    expect(form.getRadioGroup('Have you ever received a reprimand or been fined by any state licensing board?').getSelected()).toMatch(/^Yes/);
    expect(form.getRadioGroup('Have any of your board certifications or eligibility ever been revoked?').getSelected()).toMatch(/^No/);
    expect(text('QUESTION NUMBER_Row_1')).toBe('2');
    expect(text('PLEASE EXPLAIN_Row_1')).toMatch(/^Fined in 2015/);
    expect(text('QUESTION NUMBER_Row_2')).toBe('');
    expect(text('PLEASE EXPLAIN_Row_2')).toBeTruthy();
  });

  it('counts answers, asks for explanations, and never cuts one silently', () => {
    const p = typed();
    expect(answeredCount(p)).toBe(23);
    expect(unexplained(p)).toEqual([]);
    expect(unexplained({ ...p, disclosure_notes: {} })).toEqual(['2']); // 16 goes on the claims page
    expect(adverseAction(p)).toBe('Yes');
    expect(adverseAction({ disclosures: answers([]) })).toBe('No');
    expect(adverseAction({ disclosures: { 1: 'No' } })).toBe('');
    const long = explainLines({ disclosures: { 1: 'Yes' }, disclosure_notes: { 1: 'word '.repeat(2000) } });
    expect(long).toHaveLength(EXPLAIN_LINES);
    expect(long.at(-1)!.text).toContain('Continued');
  });

  it('a generic form gets reference boxes from the references, never from the clinic', () => {
    const f = (name: string) => ({ name, type: 'text' as const, options: [] });
    expect(suggestMapping(['Reference 2 Phone', 'reference_1_name', 'Reference Address', 'Office Phone'].map(f))).toEqual({
      'Reference 2 Phone': 'caqh.ref.1.phone', reference_1_name: 'caqh.ref.0.name', 'Office Phone': 'location.service_phone',
    });
  });

  it('reads months both ways', () => {
    expect([parseMonth('7/2015'), parseMonth('2015-07'), parseMonth(''), parseMonth('13/2015'), parseMonth('2015')]).toEqual(['2015-07', '2015-07', '', null, null]);
    expect(fmtMonth('2015-07')).toBe('07/2015');
  });
});

describe('typed-in answers and a later CAQH import', () => {
  it('keeps what was typed, takes what CAQH has, and does not double a match', () => {
    const cur = { ...typed(), education: [school('State U'), school('Old CAQH row', false)], references: [ref('Pat Lee'), ref('Only Mine')], email: 'mine@sample.invalid' };
    const caqh = { ...blankCaqhProfile(), education: [{ ...school('STATE U', false), degree: '' }], references: [{ ...ref('Pat Lee', false), phone: '555-0199', fax: '' }], disclosures: { 2: 'No' as const } };
    const out = keepTyped(caqh, cur);
    expect(out.education.map((e) => [e.school, e.degree])).toEqual([['STATE U', 'MD']]);
    expect(out.references.map((r) => [r.name, r.phone])).toEqual([['Pat Lee', '555-0199'], ['Only Mine', '555-0100']]);
    expect(out.disclosures['2']).toBe('No');
    expect(out.disclosures['16']).toBe('Yes');
    expect(out.training).toHaveLength(7);
    expect(out.email).toBe('mine@sample.invalid');
    expect(keepTyped(caqh, undefined)).toBe(caqh);
  });
  it('merging two records keeps rows from both', () => {
    const a = { ...blankCaqhProfile(), references: [ref('A', false)] }, b = { ...blankCaqhProfile(), references: [ref('B', false)] };
    expect(mergeProfiles(a, b)!.references.map((r) => r.name)).toEqual(['A', 'B']);
    expect(mergeProfiles(undefined, b)).toBe(b);
  });
});
