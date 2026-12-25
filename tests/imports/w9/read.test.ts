// @vitest-environment node
// Real blank IRS forms, filled with made-up values.
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { readW9 } from '../../../src/imports/w9/read';
import { fixture, pdfjs } from '../caqh/parser/pdf-node';
import { GROUP, makeW9 } from './make';

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const read = async (u: Uint8Array | ArrayBuffer) => readW9(u instanceof ArrayBuffer ? u : ab(u), pdfjs);
const ok = async (u: Uint8Array) => {
  const r = await read(u);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const VALUES = { name: 'SAMPLE Lone Star Health PLLC', dba: 'SAMPLE Lone Star Clinic', ein: '991234567', street: '900 Example Tower, Suite 12', city: 'Austin', state: 'TX', zip: '78701' };

describe.each([2018, 2024] as const)('the %s form', (year) => {
  it('reads a filled form, without the requester or account number', async () =>
    expect(await ok(await makeW9(year, GROUP))).toEqual({ ok: true, values: { ...VALUES, tax_class: 'C corporation' }, notes: [] }));
  it('reads a form saved as plain pages', async () =>
    expect((await ok(await makeW9(year, GROUP, true))).values).toMatchObject(VALUES));
  it.each([[0, 'Individual/sole proprietor'], [2, 'S corporation'], [3, 'Partnership'], [4, 'Trust/estate']])('reads tax box %i', async (tick, name) =>
    expect((await ok(await makeW9(year, { ...GROUP, tick }))).values.tax_class).toBe(name));
  it('reads the letter of an LLC', async () =>
    expect((await ok(await makeW9(year, { text: { ...GROUP.text, 3: 'S' }, tick: 5 }))).values.tax_class).toBe('LLC taxed as S corporation'));
  it('reads what is written beside Other', async () =>
    expect((await ok(await makeW9(year, { text: { ...GROUP.text, 4: 'Nonprofit corporation' }, tick: 6 }))).values.tax_class).toBe('Nonprofit corporation'));
  it.each([false, true])('never gives back an SSN (flat: %s)', async (flat) => {
    const r = await ok(await makeW9(year, { text: { ...GROUP.text, 11: '900', 12: '12', 13: '3456', 14: '', 15: '' }, tick: 0 }, flat));
    expect(r.values.ein).toBe('');
    expect(r.notes.join(' ')).toContain('SSN');
    expect(JSON.stringify(r)).not.toMatch(/3456/);
  });
});

it('says so when the Tax ID is not complete', async () => {
  const r = await ok(await makeW9(2024, { text: { ...GROUP.text, 15: '12345' }, tick: 1 }));
  expect(r.values.ein).toBe('');
  expect(r.notes.join(' ')).toMatch(/Tax ID/);
});
it('keeps an address line it cannot split', async () => {
  const r = await ok(await makeW9(2024, { text: { ...GROUP.text, 8: 'Austin' }, tick: 1 }));
  expect(r.values).toMatchObject({ city: 'Austin', state: '', zip: '' });
  expect(r.notes.join(' ')).toMatch(/city/i);
});
it('finds the form behind a cover page', async () => {
  const out = await PDFDocument.load(await makeW9(2024, GROUP, true));
  out.insertPage(0).drawText('Cover page');
  expect((await ok(await out.save())).values).toMatchObject(VALUES);
});
it.each([
  ['a blank form', 'w9_blank_2024.pdf', /not filled/],
  ['another PDF', 'not_caqh.pdf', /not a W-9/],
  ['a scan', 'caqh_scanned.pdf', /picture/],
])('stops at %s', async (_, file, error) => expect(await read(fixture(file))).toEqual({ ok: false, error: expect.stringMatching(error) }));
it('stops at a file that is no PDF', async () => expect(await read(new TextEncoder().encode('hello'))).toMatchObject({ ok: false }));
