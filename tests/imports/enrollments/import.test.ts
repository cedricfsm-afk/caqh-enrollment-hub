import { beforeEach, describe, expect, it } from 'vitest';
import { changedSinceBatch, revertBatch, revertBlocker, revertEntry } from '../../../src/credentialing/audit/audit';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { deleteProvider, upsert } from '../../../src/core/db/repo';
import { TEMPLATE_HEADERS, columnsProblem, findHeaderRow, suggestColumns } from '../../../src/imports/enrollments/columns';
import { planRows, problemCsv, unknownWords, type HubData, type PlanInput } from '../../../src/imports/enrollments/plan';
import { readDate, readFile, readPasted } from '../../../src/imports/enrollments/read';
import { loadHubData, planStamp, saveImport } from '../../../src/imports/enrollments/save';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { loadSampleData } from '../../../src/sample/sample-data';
import { makeXlsx } from './fixture';

let hub: HubData;
beforeEach(async () => {
  lock();
  localStorage.clear();
  await db.delete();
  await db.open();
  await setupPasscode('test passcode');
  await seedPayers();
  await loadSampleData();
  hub = await loadHubData();
});

const input = (rows: string[][], extra: Partial<PlanInput> = {}): PlanInput =>
  ({ rows, headerRow: 1, columns: suggestColumns(rows[0]), words: {}, picks: {}, date1904: false, ...extra });
const prov = (id: string) => hub.providers.find((p) => p.provider_id === id)!;
const loc = (id: string) => hub.locations.find((l) => l.location_id === id)!;
const H = ['Individual_NPI', 'Provider_Last_Name', 'Provider_First_Name', 'Facility_Group_Name', 'Group_NPI', 'Payer_Name', 'Status', 'Date_Submitted', 'Tracking_Ref_No'];
const line = (p: string, l: string, payer: string, status = '', date = '', ref = '') =>
  [prov(p).individual_npi, prov(p).legal_last_name, prov(p).legal_first_name, loc(l).service_location_name, loc(l).group_npi, payer, status, date, ref];

/** One row of each kind (two New: one also needs a new location assignment). */
const mixed = () => [H,
  line('sample-prov-1', 'sample-loc-1', 'Cigna', 'Submitted', '1/5/2026'),
  line('sample-prov-1', 'sample-loc-2', 'Wellpoint', 'Draft'),
  line('sample-prov-1', 'sample-loc-1', 'Aetna', 'Approved'),
  line('sample-prov-1', 'sample-loc-1', 'TMHP', 'Approved'),
  line('sample-prov-1', 'sample-loc-1', 'Lone Star Mutual', 'Draft'),
  ['1111111112', 'SAMPLE-Nobody', 'Pat', '', '', 'Cigna', 'Draft', '', ''],
];
const kinds = (rows: ReturnType<typeof planRows>) => rows.map((r) => r.kind);
const tables = async () => JSON.stringify([await db.providers.toArray(), await db.locations.toArray(), await db.assignments.toArray(), await db.enrollments.toArray(), await db.payers.toArray()]);
async function run(rows: string[][], mode: 'skip' | 'update' = 'update') {
  const i = input(rows);
  const d = await loadHubData();
  return saveImport(i, mode, 'test.csv', planStamp(i, d, mode));
}
const head = async () => (await db.audit_log.toArray()).find((e) => e.action_type === 'BULK_ENROLLMENT_IMPORT')!;

describe('reading files', () => {
  it('reads every visible Excel row, number cells, formula results and date cells', async () => {
    const many = Array.from({ length: 60 }, (_, i) => [1234567893, `Row ${i}`, 46027]);
    const bytes = await makeXlsx([
      { name: 'Hidden', hidden: true, rows: [['x']] },
      { name: 'List', rows: [['NPI', 'Payer', 'Date Submitted'], ...many, [{ f: 'A2', v: '1234567893' }, 'Last', 46027]] },
    ]);
    const r = await readFile(new File([bytes as BlobPart], 'a.xlsx'));
    if (!r.ok) throw new Error(r.error);
    expect(r.source.sheets.map((s) => s.name)).toEqual(['List']);
    expect(r.source.sheets[0].rows).toHaveLength(62);
    expect(r.source.sheets[0].rows[61]).toEqual(['1234567893', 'Last', '46027']);
    expect(readDate('46027')).toBe('2026-01-05');
  });

  it('reads pasted tabs and older CSV encodings, and says why a file fails', async () => {
    const p = readPasted('Payer\tStatus\nAetna\tDraft');
    expect(p.ok && p.source.sheets[0].rows).toEqual([['Payer', 'Status'], ['Aetna', 'Draft']]);
    const c = await readFile(new File([new Uint8Array([0x50, 0xe9, 0x72, 0x65, 0x7a])], 'a.csv'));
    expect(c.ok && c.source.sheets[0].rows[0][0]).toBe('Pérez');
    expect(await readFile(new File(['x'], 'a.xls'))).toMatchObject({ ok: false });
    expect(await readFile(new File(['x'], 'a.xlsx'))).toMatchObject({ ok: false });
    expect(readPasted(' \n ')).toMatchObject({ ok: false });
  });

  it('reads the date styles people use and rejects the rest', () => {
    for (const t of ['1/5/2026', '01-05-2026', '2026-01-05', '1/5/26', '1/5/2026 0:00', '2026-01-05T00:00:00', '2026-01-05 12:00:00 AM']) expect(readDate(t), t).toBe('2026-01-05');
    expect(readDate('44565', true)).toBe('2026-01-05');
    for (const t of ['soon', '2/30/2026', '78758', '13/1/2026', '5']) expect(readDate(t), t).toBeNull();
  });
});

describe('columns', () => {
  it('maps its own template and common header names, and finds the header row', () => {
    expect(Object.keys(suggestColumns([...TEMPLATE_HEADERS]))).toHaveLength(17);
    expect(suggestColumns(['Provider Name', 'NPI', 'Payor', 'Location', 'Effective Date'])).toEqual({ full_name: 0, individual_npi: 1, payer_name: 2, location_name: 3 });
    expect(findHeaderRow([['Enrollment tracker 2026'], [], ['NPI', 'Payer']])).toBe(3);
    expect(findHeaderRow([['1234567893', 'Aetna']])).toBe(0);
    expect(columnsProblem({ payer_name: 0 })).toMatch(/provider/);
    expect(columnsProblem({ payer_name: 0, last_name: 1 })).toBeNull();
  });

  it('lists unknown words once, and uses the word the user picks', () => {
    const rows = [H, line('sample-prov-1', 'sample-loc-1', 'Cigna', 'Pending w/ payer'), line('sample-prov-1', 'sample-loc-1', 'UHC', 'pending w/ payer')];
    const [u, ...rest] = unknownWords(input(rows));
    expect(rest).toEqual([]);
    expect(u).toMatchObject({ field: 'status', count: 2 });
    expect(kinds(planRows(input(rows), hub))).toEqual(['Error', 'Error']);
    expect(planRows(input(rows, { words: { [u.key]: 'In Review' } }), hub).map((r) => r.enrollment?.status)).toEqual(['In Review', 'In Review']);
    expect(planRows(input(rows, { words: { [u.key]: '' } }), hub)[0].enrollment?.status).toBe('Draft');
  });
});

describe('matching', () => {
  const one = (r: string[], extra: Partial<PlanInput> = {}, d = hub) => planRows(input([H, r], extra), d)[0];

  it('sorts a mixed file into all five kinds', () => {
    const rows = planRows(input(mixed()), hub);
    expect(kinds(rows)).toEqual(['New', 'New', 'Update', 'Unchanged', 'Needs a match', 'Error']);
    expect(rows[1]).toMatchObject({ payer: 'Amerigroup (Wellpoint)', assigns: true });
    expect(rows[2].changes).toEqual([{ field: 'status', before: 'Submitted', after: 'Approved' }]);
    expect(rows[5].problems[0]).toMatch(/No provider with this NPI/);
  });

  it('asks when one Group NPI covers several locations, and a pick answers every row with that text', () => {
    const d = { ...hub, locations: [...hub.locations, { ...blankLocation('l3'), service_location_name: 'SAMPLE Annex', group_npi: loc('sample-loc-1').group_npi }] };
    const byNpi = ['sample-prov-1', 'sample-prov-3'].map((p) => { const r = line(p, 'sample-loc-1', 'Cigna'); r[3] = ''; return r; });
    const open = planRows(input([H, ...byNpi]), d);
    expect(kinds(open)).toEqual(['Needs a match', 'Needs a match']);
    expect(open[0].choices[0].options.filter((o) => o.likely).map((o) => o.id)).toEqual(['sample-loc-1', 'l3']);
    const done = planRows(input([H, ...byNpi], { picks: { [open[0].choices[0].key]: 'l3' } }), d);
    expect(done.map((r) => r.enrollment?.location_id)).toEqual(['l3', 'l3']);
    expect(one(line('sample-prov-1', 'sample-loc-1', 'Cigna'), {}, d).kind).toBe('New'); // the name settles it
  });

  it('a row with no location asks per provider', () => {
    const a = line('sample-prov-1', 'sample-loc-1', 'Cigna'); a[3] = a[4] = '';
    const b = line('sample-prov-2', 'sample-loc-1', 'Cigna'); b[3] = b[4] = '';
    const [x, y] = planRows(input([H, a, b]), hub);
    expect(x.kind).toBe('Needs a match');
    expect(x.choices[0].key).not.toBe(y.choices[0].key);
  });

  it('matches by name without an NPI, but asks about two people or a different name on the NPI', () => {
    const p = prov('sample-prov-1');
    const r = line('sample-prov-1', 'sample-loc-1', 'Cigna'); r[0] = '';
    r[2] = `${p.legal_first_name} Q`; r[1] = `${p.legal_last_name}, MD`;
    expect(one(r).kind).toBe('New');
    const twin = { ...blankProvider('twin'), legal_last_name: p.legal_last_name, legal_first_name: p.legal_first_name, individual_npi: '1999999992' };
    expect(one(r, {}, { ...hub, providers: [...hub.providers, twin] }).choices[0].options).toHaveLength(2);
    const last = [...r]; last[2] = '';
    expect(one(last).kind).toBe('Needs a match');
    const wrong = line('sample-prov-1', 'sample-loc-1', 'Cigna'); wrong[1] = 'SAMPLE-Someoneelse';
    expect(one(wrong).kind).toBe('Needs a match');
  });

  it('reads a one-column provider name both ways round', () => {
    const p = prov('sample-prov-1');
    for (const n of [`${p.legal_last_name}, ${p.legal_first_name}`, `${p.legal_first_name} ${p.legal_last_name}`, `${p.legal_first_name} Q ${p.legal_last_name}, FNP-C`]) {
      const rows = [['Provider Name', 'Location', 'Payer'], [n, loc('sample-loc-1').service_location_name, 'Cigna']];
      expect(planRows(input(rows), hub)[0].enrollment?.provider_id, n).toBe('sample-prov-1');
    }
  });

  it('flags bad NPIs, bad dates, blank payers and repeats', () => {
    const l = (i: number, v: string) => { const r = line('sample-prov-1', 'sample-loc-1', 'Cigna'); r[i] = v; return r; };
    expect(one(l(0, '1.23E+09')).problems[0]).toMatch(/not a 10-digit NPI/);
    expect(one(l(7, 'soon')).problems[0]).toBe('Date submitted "soon" is not a date.');
    expect(one(l(5, '')).problems[0]).toBe('No payer in this row.');
    const rep = planRows(input([H, l(8, 'A'), l(8, 'B')]), hub);
    expect(rep[1].problems).toEqual(['Same provider, location and payer as row 2.']);
  });

  it('an update never blanks a filled field', () => {
    const e = hub.enrollments.find((x) => x.payer_id === 'aetna')!;
    const r = one(line('sample-prov-1', 'sample-loc-1', 'Aetna', 'Approved'));
    expect(r.enrollment).toEqual({ ...e, status: 'Approved' });
  });

  it('the problem CSV has only template columns: other columns of the file never go in', () => {
    const rows = [[...H, 'SSN'], ['1111111112', 'SAMPLE-Nobody', 'Pat', '', '', 'Cigna', '', '', '', '900-12-3456'], [...line('sample-prov-1', 'sample-loc-1', 'Cigna'), '900-12-3456']];
    const csv = problemCsv(planRows(input(rows), hub));
    expect(csv.trim().split('\r\n')).toHaveLength(2);
    expect(csv).toContain('No provider with this NPI');
    expect(csv).not.toContain('3456');
  });
});

describe('save and undo', () => {
  it('one undo restores the exact prior data', async () => {
    const before = await tables();
    expect(await run(mixed())).toEqual({ created: 2, updated: 1, assigned: 1 });
    expect((await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna']))!.status).toBe('Approved');
    expect(await db.assignments.get(['sample-prov-1', 'sample-loc-2'])).toMatchObject({ is_primary_location: false });
    const h = await head();
    const all = await db.audit_log.toArray();
    expect(all.filter((e) => e.batch_id === h.batch_id)).toHaveLength(5); // 4 writes + the import itself
    expect(changedSinceBatch(h.batch_id!, all)).toBe(0);
    expect(await revertBatch(h.log_id)).toEqual({ ok: true, undone: 4, kept: 0 });
    expect(await tables()).toBe(before);
    expect(revertBlocker((await db.audit_log.get(h.log_id))!)).toBe('Already reverted.');
    expect(await revertBatch(h.log_id)).toMatchObject({ ok: false });
  });

  it('Skip leaves existing enrollments alone, and a second import of the file changes nothing', async () => {
    expect(await run(mixed(), 'skip')).toEqual({ created: 2, updated: 0, assigned: 1 });
    expect((await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'aetna']))!.status).toBe('Submitted');
    expect(await run(mixed(), 'skip')).toEqual({ created: 0, updated: 0, assigned: 0 });
  });

  it('saves nothing when the data changed after the preview', async () => {
    const i = input(mixed());
    const stamp = planStamp(i, hub, 'update');
    await upsert('enrollments', { ...hub.enrollments.find((e) => e.payer_id === 'aetna')!, tracking_ref_no: 'SAMPLE-NEW' }, 'ui');
    const before = await tables();
    await expect(saveImport(i, 'update', 'test.csv', stamp)).rejects.toThrow(/changed since this preview/);
    expect(await tables()).toBe(before);
  });

  it('counts later edits, keeps a location newer enrollments use, and skips rows undone one by one', async () => {
    await run(mixed());
    const h = await head();
    const cigna = (await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'cigna']))!;
    await upsert('enrollments', { ...cigna, status: 'Approved' }, 'ui');
    await upsert('enrollments', blankEnrollment('sample-prov-1', 'sample-loc-2', 'uhc'), 'ui');
    const aetna = (await db.audit_log.toArray()).find((e) => e.batch_id === h.batch_id && e.action_type === 'UPDATE')!;
    expect((await revertEntry(aetna.log_id)).ok).toBe(true);
    expect(changedSinceBatch(h.batch_id!, await db.audit_log.toArray())).toBe(1);
    expect(await revertBatch(h.log_id)).toEqual({ ok: true, undone: 2, kept: 1 });
    expect(await db.enrollments.get(['sample-prov-1', 'sample-loc-1', 'cigna'])).toBeUndefined();
    expect(await db.assignments.get(['sample-prov-1', 'sample-loc-2'])).toBeDefined();
  });

  it('undo never brings back rows of a provider deleted since', async () => {
    await run(mixed());
    await deleteProvider('sample-prov-1');
    expect(await revertBatch((await head()).log_id)).toMatchObject({ ok: true, kept: 1 });
    expect(await db.enrollments.where('provider_id').equals('sample-prov-1').count()).toBe(0);
  });
});
