import { beforeEach, describe, expect, it } from 'vitest';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { blankAssignment } from '../../../src/core/model/factories';
import type { SheetTemplate } from '../../../src/core/model/types';
import { loadSampleData } from '../../../src/sample/sample-data';
import { generateSheet, planRows, sheetFileName } from '../../../src/forms/sheet/fill';
import { deleteSheetTemplate, listSheetTemplates, saveSheetTemplate } from '../../../src/forms/sheet/store';
import { inspectXlsx } from '../../../src/files/xlsx';
import { makeRosterXlsx } from './fixture';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const ALL = ['sample-prov-1', 'sample-prov-2', 'sample-prov-3'];
const LOCS = ['sample-loc-1', 'sample-loc-2'];

const xlsxTemplate = async (mapping: Record<string, string>, row_mode: SheetTemplate['row_mode'] = 'provider_location'): Promise<SheetTemplate> => ({
  template_id: 't1', name: 'BCBS Roster', file_name: 'r.xlsx', kind: 'xlsx', file_bytes: await makeRosterXlsx(),
  sheet_name: 'Roster & Locations', header_row: 2, first_data_row: 4, row_mode, mapping, created_at: '', updated_at: '',
});

const rowsOf = async (blob: Blob) => {
  const r = await inspectXlsx(new Uint8Array(await blob.arrayBuffer()));
  if (!r.ok) throw new Error('bad xlsx');
  return r.sheets[1].head;
};

describe('planRows', () => {
  it('provider_location: one row per assigned provider at each picked location', async () => {
    const one = await planRows('provider_location', { providerIds: ALL, locationIds: ['sample-loc-2'] });
    expect(one.skipped).toEqual(['SAMPLE-Rivera, Alicia']);
    await db.assignments.put({ ...blankAssignment('sample-prov-1', 'sample-loc-2'), is_primary_location: false });
    const { rows, skipped } = await planRows('provider_location', { providerIds: ALL, locationIds: LOCS });
    expect(rows.map((r) => [r.provider!.provider_id, r.location?.location_id])).toEqual([
      ['sample-prov-3', 'sample-loc-1'], ['sample-prov-1', 'sample-loc-1'],
      ['sample-prov-3', 'sample-loc-2'], ['sample-prov-2', 'sample-loc-2'], ['sample-prov-1', 'sample-loc-2'],
    ]);
    expect(skipped).toEqual([]);
  });

  it('provider: one row each, primary picked location first', async () => {
    await db.assignments.put({ ...blankAssignment('sample-prov-1', 'sample-loc-2'), is_primary_location: false });
    const { rows } = await planRows('provider', { providerIds: ['sample-prov-1', 'sample-prov-2'], locationIds: ['sample-loc-2', 'sample-loc-1'] });
    expect(rows.map((r) => [r.provider!.provider_id, r.location?.location_id, !!r.assignment])).toEqual([
      ['sample-prov-2', 'sample-loc-2', true], ['sample-prov-1', 'sample-loc-1', true],
    ]);
    const none = await planRows('provider', { providerIds: ['sample-prov-1'], locationIds: [] });
    expect(none.rows[0].location).toBeNull();
  });
});

describe('generateSheet', () => {
  it('fills the xlsx template: MM-DD-YYYY dates, Y/N columns, middle initial, full SSN only when mapped', async () => {
    const t = await xlsxTemplate({
      C: 'location.ein_tin', E: 'provider.legal_first_name', F: 'provider.middle_initial', G: 'provider.legal_last_name',
      H: 'provider.dob', I: 'provider.ssn_last4', J: 'assignment.is_primary_location', K: 'location.service_address_1',
    });
    const r = await generateSheet(t, { providerIds: ALL, locationIds: ['sample-loc-1'], today: '2026-12-21' });
    expect(r.name).toBe('BCBS-Roster_2026-12-21.xlsx');
    expect(r.rows).toBe(2);
    expect(r.skipped).toEqual(['SAMPLE-Okafor, Daniel']);
    const head = await rowsOf(r.blob);
    const loc = (await db.locations.get('sample-loc-1'))!;
    expect(head[3].slice(2, 11)).toEqual([loc.ein_tin, '', 'Grace', '', 'SAMPLE-Nguyen', '02-18-1990', '***-**-6666', 'Y', loc.service_address_1]);
    expect(head[4].slice(4, 10)).toEqual(['Alicia', 'M', 'SAMPLE-Rivera', '04-12-1979', '***-**-2222', 'Y']);
    expect(head[1][8]).toBe('* Social Security Number'); // header row untouched

    const withSsn = await generateSheet({ ...t, mapping: { I: 'provider.ssn_full' } }, { providerIds: ['sample-prov-1'], locationIds: [] });
    expect((await rowsOf(withSsn.blob))[3][8]).toBe('900112222');
  });

  it('fills a CSV template', async () => {
    const csv = 'Last Name,First Name,DOB,Location Designation Primary or Secondary,Notes\r\n';
    const t: SheetTemplate = {
      template_id: 'c1', name: 'Phys Roster', file_name: 'p.csv', kind: 'csv', file_bytes: new TextEncoder().encode(csv),
      sheet_name: '', header_row: 1, first_data_row: 2, row_mode: 'provider_location',
      mapping: { A: 'provider.legal_last_name', B: 'provider.legal_first_name', C: 'provider.dob', D: 'assignment.location_designation' },
      created_at: '', updated_at: '',
    };
    const r = await generateSheet(t, { providerIds: ['sample-prov-1', 'sample-prov-2'], locationIds: LOCS, today: '2026-12-21' });
    expect(r.name).toBe('Phys-Roster_2026-12-21.csv');
    expect(await r.blob.text()).toBe(`${csv}SAMPLE-Rivera,Alicia,04-12-1979,Primary,\r\nSAMPLE-Okafor,Daniel,09-30-1984,Primary,\r\n`);
  });

  it('sheetFileName is filesystem-safe', () => {
    expect(sheetFileName({ name: 'TX / Onboarding: Roster', kind: 'xlsx' }, '2026-12-21')).toBe('TX-Onboarding-Roster_2026-12-21.xlsx');
  });
});

describe('sheet template store', () => {
  it('saves, renames and deletes', async () => {
    const t = await xlsxTemplate({ E: 'provider.legal_first_name' });
    const { template_id: _i, created_at: _c, updated_at: _u, ...input } = t;
    const id = await saveSheetTemplate(input);
    const [saved] = await listSheetTemplates();
    expect(saved).toMatchObject({ template_id: id, name: 'BCBS Roster', sheet_name: 'Roster & Locations', header_row: 2, mapping: { E: 'provider.legal_first_name' } });
    expect(new Uint8Array(saved.file_bytes)).toEqual(t.file_bytes);
    await saveSheetTemplate({ ...input, template_id: id, name: '  ' });
    expect((await listSheetTemplates()).map((x) => x.name)).toEqual(['Untitled roster']);
    await deleteSheetTemplate(id);
    expect(await listSheetTemplates()).toEqual([]);
  });
});
