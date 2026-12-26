// @vitest-environment node
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { FIELDS, LETTERS, blanks, fillLetter, mismatch, splitSubject, type LetterFacts } from '../../../src/forms/letters/letters';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';
import { blockPdf } from '../../../src/files/block-pdf';

const payer: Payer = { payer_id: 'x', name: 'SAMPLE Plan', category: 'Commercial', preset: 'commercial', is_custom: false, sort_order: 1 };
const provider = { ...blankProvider('p'), legal_first_name: 'Ana', legal_last_name: 'SAMPLE', degree: 'MD', individual_npi: '1234567893' };
const location = { ...blankLocation('l'), group_name: 'SAMPLE Clinic', group_npi: '1999999992', ein_tin: '12-3456789', service_address_1: '1 Main St', service_city: 'Austin', service_state: 'TX', service_zip: '78701', cred_contact_name: 'Pat Sample', cred_contact_email: 'pat@example.com' };
const enrollment = { ...blankEnrollment('p', 'l', 'x'), date_submitted: '2026-10-01', tracking_ref_no: 'REF-1' };
const facts: LetterFacts = { provider, location, payer, enrollment, username: 'me', today: '2026-12-24' };
const body = (id: string) => LETTERS.find((l) => l.id === id)!.body;

describe('letters', () => {
  it('only uses fields the app can fill', () => {
    for (const l of LETTERS) for (const m of l.body.matchAll(/\{(\w+)\}/g)) expect(FIELDS).toHaveProperty(m[1]);
  });

  it('fills the letter from the record', () => {
    const t = fillLetter(body('follow_up'), facts);
    for (const s of ['12-24-2026', 'SAMPLE Plan', 'Provider: Ana SAMPLE, MD', 'NPI: 1234567893', 'Tax ID: 12-3456789', '1 Main St, Austin, TX 78701', '10-01-2026', 'REF-1', 'Pat Sample', 'pat@example.com']) expect(t).toContain(s);
    expect(t).not.toMatch(/[{}]/);
    expect(blanks(t)).toEqual([]);
  });

  it('says what is missing, and leaves out lines nobody needs', () => {
    const t = fillLetter(body('follow_up'), { ...facts, payer: null, enrollment: undefined });
    expect(blanks(t)).toEqual(['payer', 'date submitted']);
    expect(t).not.toContain('Reference number');
    expect(blanks(fillLetter(body('denial'), facts))).toContain('reason in the denial letter');
  });

  it('is about the group when there is no provider', () => {
    const t = fillLetter(body('follow_up'), { ...facts, provider: null, enrollment: undefined });
    expect(t).toContain('Group: SAMPLE Clinic');
    expect(t).toContain('NPI: 1999999992');
    expect(t).not.toContain('Provider: ');
    expect(t).not.toContain('Group NPI');
  });

  it('gives every email a subject and every letter none', () => {
    expect(new Set(LETTERS.map((l) => l.id)).size).toBe(LETTERS.length);
    for (const l of LETTERS) expect(!!splitSubject(l.body).subject, l.label).toBe(l.to !== 'payer');
    const t = splitSubject(fillLetter(body('p_approved'), { ...facts, enrollment: { ...enrollment, status: 'Approved', effective_date_actual: '2026-12-01', plans: ['Gold', 'PPO'] } }));
    expect(t.subject).toBe('You are in network with SAMPLE Plan');
    expect(t.message).toMatch(/^Hello Ana,/);
    expect(t.message).toContain('Plans: Gold, PPO');
    expect(blanks(t.message)).toEqual([]);
    expect(fillLetter(body('p_approved'), facts)).not.toContain('Plans:');
  });

  it('warns when the enrollment does not back up the message', () => {
    const l = LETTERS.find((x) => x.id === 'p_approved')!;
    expect(mismatch(l, { ...enrollment, status: 'In Review' }, payer)).toContain('In Review');
    expect(mismatch(l, { ...enrollment, status: 'Loaded' }, payer)).toBe('');
    expect(mismatch(l, { ...enrollment, status: 'Approved', enrollment_action: 'Termination' }, payer)).not.toBe('');
    expect(mismatch(l, undefined, payer)).toContain('no SAMPLE Plan enrollment');
    expect(mismatch(LETTERS.find((x) => x.id === 'p_caqh')!, undefined, payer)).toBe('');
  });

  it('keeps words it does not know in an edited template', () => {
    expect(fillLetter('Dear {who}, {payer}', facts)).toBe('Dear {who}, SAMPLE Plan');
  });

  it('makes a PDF, one page for a normal letter', async () => {
    for (const l of LETTERS) {
      const doc = await PDFDocument.load(await blockPdf(l.label, [{ kind: 'p', text: fillLetter(l.body, facts) }], { margin: 72 }));
      expect(doc.getPageCount(), l.label).toBe(1);
    }
  });
});
