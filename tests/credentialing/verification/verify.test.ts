// @vitest-environment node
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { blankProvider } from '../../../src/core/model/factories';
import type { Verification } from '../../../src/core/model/types';
import { mergedProvider } from '../../../src/credentialing/readiness/merge';
import { blockPdf } from '../../../src/files/block-pdf';
import { checkState, latestCheck, logBlocks, verifyItems } from '../../../src/credentialing/verification/items';

const today = '2026-12-24';
const check = (over: Partial<Verification>): Verification => ({ id: 'v', item: 'education', label: 'Education and training', source: 'School', verified_on: today, result: 'Verified', by: 'Sample User', note: '', ...over });
const p = { ...blankProvider('p'), individual_npi: '1234567893', primary_license_state: 'TX', primary_license_number: 'q1234', dea_number: 'BS1234563' };

describe('verification log', () => {
  it('lists what is on the record, and a new license number is a new item', () => {
    const items = verifyItems(p);
    expect(items.map((i) => i.label)).toEqual(expect.arrayContaining(['NPI 1234567893', 'TX license q1234', 'Education and training']));
    expect(items.some((i) => i.label.startsWith('DEA BS1234563'))).toBe(true);
    const old = items.find((i) => i.label.startsWith('TX license'))!.id;
    expect(verifyItems({ ...p, primary_license_number: 'R9' }).some((i) => i.id === old)).toBe(false);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(verifyItems(blankProvider('x')).map((i) => i.id)).toEqual(['education', 'claims', 'actions', 'work']);
  });

  it('counts a check for 120 days', () => {
    expect(checkState(undefined, today).state).toBe('none');
    expect(checkState(check({}), today)).toEqual({ state: 'fresh', text: 'Checked today' });
    expect(checkState(check({ verified_on: '2026-08-26' }), today).state).toBe('fresh'); // 120 days
    expect(checkState(check({ verified_on: '2026-08-25' }), today).state).toBe('old'); // 121 days
    expect(checkState(check({ result: 'Problem found', verified_on: '2026-01-01' }), today).state).toBe('problem');
  });

  it('uses the newest check, and of two on one day the one added last', () => {
    const q = { ...p, verifications: [check({ id: 'b', result: 'Problem found' }), check({ id: 'a' }), check({ id: 'c', verified_on: '2026-01-01' })] };
    expect(latestCheck(q, 'education')?.id).toBe('b');
  });

  it('puts every check, and what has none, in the PDF', async () => {
    const q = { ...p, verifications: Array.from({ length: 60 }, (_, i) => check({ id: `${i}`, note: 'Active, no board action on file at the time of this check' })) };
    const blocks = logBlocks(q, 'SAMPLE, Person', today);
    expect(blocks.find((b) => b.kind === 'table')).toMatchObject({ rows: expect.arrayContaining([expect.arrayContaining(['12-24-2026', 'Sample User'])]) });
    expect(blocks.find((b) => b.kind === 'list')).toMatchObject({ items: expect.arrayContaining(['NPI 1234567893']) });
    const doc = await PDFDocument.load(await blockPdf('Verification log', blocks, { widths: [13, 26, 22, 13, 14, 22], pageNumbers: true }));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it('keeps the checks of both records in a merge', () => {
    const out = mergedProvider({ ...p, verifications: [check({ id: 'a' })] }, { ...blankProvider('q'), verifications: [check({ id: 'b' })] }, {});
    expect(out.verifications?.map((v) => v.id)).toEqual(['a', 'b']);
  });
});
