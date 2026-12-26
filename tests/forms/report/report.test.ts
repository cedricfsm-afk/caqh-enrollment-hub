import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';
import { reportPdf } from '../../../src/forms/report/pdf';
import { buildReport, reportFileName } from '../../../src/forms/report/status';
import { reportXlsx } from '../../../src/forms/report/xlsx';
import { collectExpirations } from '../../../src/credentialing/expirations/items';
import { readFile } from '../../../src/imports/enrollments/read';

const T = '2026-12-23';
const p = { ...blankProvider('p'), legal_last_name: 'SAMPLE-Núñez', legal_first_name: 'Zoë', degree: 'MD', individual_npi: '1234567893', dob: '1980-01-31', ssn_last4: '4321', primary_license_number: 'LIC777' };
const gone = { ...blankProvider('g'), legal_last_name: 'SAMPLE-Gone', status: 'Terminated' as const };
const l = { ...blankLocation('l'), service_location_name: 'SAMPLE Clinic & Co <1>' };
const payers = [{ payer_id: 'aetna', name: 'Aetna', category: 'Commercial', sort_order: 1 }] as Payer[];
const e = { ...blankEnrollment('p', 'l', 'aetna'), status: 'Approved' as const, date_submitted: '2025-01-02', effective_date_actual: '2025-03-01', missing_items_note: 'INTERNAL',
  follow_ups: [{ id: 'n', date: '2025-02-01', method: 'Phone' as const, contact: 'Rep', reference: '', note: '=SECRET note 漢' }] };
const input = { providers: [p, gone], locations: [l], enrollments: [e, blankEnrollment('g', 'l', 'aetna')], payers, items: [] };

describe('status report', () => {
  it('holds status and dates, and no private numbers or notes unless asked', () => {
    const r = buildReport(input, { kind: 'location', id: 'l' }, { needs: true, notes: false }, T);
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0].rows).toEqual([['Aetna', 'SAMPLE Clinic & Co <1>', 'Initial', 'Approved', '01-02-2025', '03-01-2025', '03-01-2028 (est.)', '02-01-2025']]);
    const named = (status: 'Approved' | 'Draft') => buildReport({ ...input, enrollments: [{ ...e, status, plans: ['HMO', 'PPO'] }] }, { kind: 'location', id: 'l' }, { needs: false, notes: false }, T).sections[0].rows[0][0];
    expect([named('Approved'), named('Draft')]).toEqual(['Aetna (HMO, PPO)', 'Aetna']);
    const all = JSON.stringify(r);
    for (const s of ['4321', '1980', '01-31', 'LIC777', 'INTERNAL', 'SECRET', 'Rep']) expect(all).not.toContain(s);
    expect(JSON.stringify(buildReport(input, { kind: 'provider', id: 'p' }, { needs: true, notes: true }, T))).toContain('SECRET');
    expect(reportFileName(r, 'pdf', T)).toBe(`status-sample-clinic-co-1-${T}.pdf`);
  });

  it('asks for what is missing without printing any number', () => {
    const q = { ...p, primary_license_state: 'TX', primary_license_exp: '2027-01-10', dea_number: 'DEA999', dea_exp: '2026-12-01', malpractice_policy_no: 'POL55', malpractice_carrier: 'Acme', malpractice_exp: '2027-01-20', caqh_id: 'CQ88', caqh_last_attest_date: '2026-09-01',
      documents: [{ doc_type: 'OIG/SAM Check', file_present: true, expires_on: '2027-01-01', verified_at: null }, { doc_type: 'Photo ID', file_present: true, expires_on: '2027-01-01', verified_at: null }] };
    const [s] = buildReport({ ...input, items: collectExpirations([q], [l], [e], T, payers) }, { kind: 'location', id: 'l' }, { needs: true, notes: false }, T).sections;
    expect(s.needs).toHaveLength(5);
    expect(s.needs).toEqual(expect.arrayContaining(['TX License: expires 01-10-2027', 'DEA: expired 12-01-2026', 'Photo ID: expires 01-01-2027']));
    for (const x of ['LIC777', 'DEA999', 'POL55', 'CQ88', 'OIG']) expect(s.needs.join()).not.toContain(x);
  });

  it('makes a PDF with any letters and many rows, and an Excel file that reads back', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...p, provider_id: `p${i}` }));
    const r = buildReport({ ...input, providers: many, enrollments: many.map((x) => ({ ...e, provider_id: x.provider_id })) }, { kind: 'location', id: 'l' }, { needs: true, notes: true }, T);
    expect((await PDFDocument.load(await reportPdf(r))).getPageCount()).toBeGreaterThan(5);
    const back = await readFile(new File([new Uint8Array(await reportXlsx(r))], 'r.xlsx'));
    if (!back.ok) throw new Error(back.error);
    const { sheets } = back.source;
    expect(sheets[0].rows[1].join('|')).toContain('SAMPLE Clinic & Co <1>');
    expect(sheets[0].rows[1].join('|')).toContain('=SECRET note 漢');
    expect(sheets[0].rows).toHaveLength(81);
  });
});
