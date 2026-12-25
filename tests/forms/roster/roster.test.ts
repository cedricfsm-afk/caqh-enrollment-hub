import { loadSnapshot } from '../../../src/core/db/snapshot';
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { addCustomPayer, SEED_PAYERS, seedPayers } from '../../../src/core/db/payers';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { GETTERS, PRESETS, PRESET_ORDER } from '../../../src/forms/roster/presets';
import { buildPayerRoster, buildRoster, joinRows, packageRosterCsv, logRosterExport, pairKey, rosterCsv, rosterFileName, rosterTsv, scopeOptions } from '../../../src/forms/roster/roster';
import { upsert } from '../../../src/core/db/repo';
import { loadSampleData } from '../../../src/sample/sample-data';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
  await seedPayers();
  await loadSampleData();
});

const col = (preset: keyof typeof PRESETS, name: string) => PRESETS[preset].columns.indexOf(name);

describe('preset definitions', () => {
  it('every column has a getter, and required columns exist in the preset', () => {
    for (const id of PRESET_ORDER) {
      const p = PRESETS[id];
      for (const c of p.columns) expect(GETTERS[c], `${id}.${c}`).toBeTypeOf('function');
      for (const c of [...p.required, ...Object.keys(p.requiredWhen ?? {})]) expect(p.columns, `${id}.${c}`).toContain(c);
    }
  });
  it('columns match the build plan exactly, in order', () => {
    const plan = readFileSync('docs/history/original-build-plan.md', 'utf8');
    const line = (first: string) => plan.split('\n').find((l) => l.startsWith(`${first},Effective_Date`))!.trim().split(',');
    expect(PRESETS.commercial.columns).toEqual(line('Update_Type'));
    expect(PRESETS.tx_medicaid.columns).toEqual(line('Action_Type'));
    expect(PRESETS.medicare.columns).toEqual(line('Enrollment_Action'));
  });
  it('the any-state Medicaid layout has no Texas columns and uses the license of the location\'s state', async () => {
    const m = PRESETS.medicaid;
    expect([...m.columns, ...m.required].filter((c) => /TX|Texas|TMHP|TPI|PIF/i.test(c))).toEqual([]);
    const payer = await addCustomPayer('SAMPLE Sunshine Medicaid', 'Medicaid', 'medicaid', 'fl');
    const [e] = await db.enrollments.toArray();
    const l = (await db.locations.get(e.location_id))!;
    const p = (await db.providers.get(e.provider_id))!;
    await db.locations.put({ ...l, service_state: 'FL' });
    await db.providers.put({ ...p, medicaid_id: 'SAMPLE-FL-1', licenses: [...(p.licenses ?? []),
      { state: 'FL', number: 'FL-9001', type: 'MD', status: 'Active', issue_date: '2020-01-01', exp_date: '2031-01-31', practicing: 'Yes' }] });
    await db.enrollments.put({ ...e, payer_id: payer.payer_id });
    const row = buildRoster(await loadSnapshot(), 'medicaid').rows[0];
    const v = (c: string) => row.cells[col('medicaid', c)].value;
    expect([v('State_License_State'), v('State_License_Number'), v('Medicaid_ID')]).toEqual(['FL', 'FL-9001', 'SAMPLE-FL-1']);
  });
  it('14 payers still seeded; each non-none payer maps to a preset', () => {
    expect(SEED_PAYERS).toHaveLength(14);
    for (const p of SEED_PAYERS) expect(['commercial', 'tx_medicaid', 'medicare', 'none']).toContain(p.preset);
  });
});

describe('roster join', () => {
  it('one row per existing enrollment in the preset, Denied left out by default', async () => {
    const s = await loadSnapshot();
    expect(joinRows(s, 'commercial').map((r) => r.payer.payer_id)).toEqual(['aetna']);
    expect(joinRows(s, 'commercial', ['Denied']).map((r) => r.payer.payer_id)).toEqual(['uhc']);
    expect(joinRows(s, 'tx_medicaid').map((r) => r.payer.payer_id).sort()).toEqual(['superior', 'tmhp']);
    expect(joinRows(s, 'medicare').map((r) => r.payer.payer_id)).toEqual(['medicare', 'wellmed']);
  });

  it('fills columns from provider, location, assignment and enrollment', async () => {
    const t = buildRoster(await loadSnapshot(), 'commercial');
    const row = t.rows[0].cells.map((c) => c.value);
    const v = (n: string) => row[col('commercial', n)];
    expect(v('Update_Type')).toBe('Add');
    expect(v('Group_Legal_Name')).toBe('SAMPLE Lone Star Family Clinic PLLC');
    expect(v('Individual_NPI_Type1')).toBe('1987654328');
    expect(v('DOB')).toBe('04-12-1979');
    expect(v('Degree_Suffix')).toBe('MD');
    expect(v('Board_Certified_YN')).toBe('Y');
    expect(v('Malpractice_Coverage_Limits')).toBe('$1,000,000/$3,000,000');
    expect(v('Billing_Address_Same_YN')).toBe('Y');
    expect(v('Billing_Address_1')).toBe('1200 Example Pkwy');
    expect(v('Accepting_New_Patients_YN')).toBe('Y');
    expect(v('Office_Hours')).toBe('Mon–Fri 8–5');
    expect(v('Languages_Spoken')).toBe('English, Spanish');
  });

  it('never exports a full SSN; TX and Medicare show it masked', async () => {
    const s = await loadSnapshot();
    for (const id of PRESET_ORDER) {
      const t = buildRoster(s, id, ['Draft', 'Submitted', 'In Review', 'Approved', 'Denied']);
      const out = rosterCsv(t) + rosterTsv(t);
      for (const ssn of ['900112222', '900-11-2222', '900334444', '900556666']) expect(out).not.toContain(ssn);
    }
    const tx = buildRoster(s, 'tx_medicaid');
    const tmhp = tx.rows.find((r) => r.key.endsWith('|tmhp'))!;
    expect(tmhp.cells[col('tx_medicaid', 'Effective_Date')].value).toMatch(/^\d{2}-\d{2}-\d{4}$/); // falls back to actual
    expect(tx.rows.map((r) => r.cells[col('tx_medicaid', 'SSN_Last4_Masked')].value)).toContain('***-**-2222');
  });

  it('flags blank required cells, including conditional ones', async () => {
    const s = await loadSnapshot();
    const t = buildRoster(s, 'commercial');
    const eff = t.rows[0].cells[col('commercial', 'Effective_Date')];
    expect(eff).toMatchObject({ value: '', required: true, missing: true });
    expect(t.rows[0].cells[col('commercial', 'Termination_Reason')].required).toBe(false);
    expect(t.missingCount).toBeGreaterThan(0);

    const e = s.enrollments.find((x) => x.payer_id === 'aetna')!;
    await upsert('enrollments', { ...e, enrollment_action: 'Termination', effective_date_requested: '2027-01-31' }, 'ui');
    const t2 = buildRoster(await loadSnapshot(), 'commercial');
    expect(t2.rows[0].cells[col('commercial', 'Update_Type')].value).toBe('Term');
    expect(t2.rows[0].cells[col('commercial', 'Effective_Date')]).toMatchObject({ value: '01-31-2027', missing: false });
    expect(t2.rows[0].cells[col('commercial', 'Termination_Reason')]).toMatchObject({ required: true, missing: true });
  });

  it('medicare preset derives PECOS status and needs PTAN only after initial', async () => {
    const t = buildRoster(await loadSnapshot(), 'medicare');
    const [medicare, wellmed] = t.rows;
    expect(medicare.cells[col('medicare', 'PECOS_Enrollment_Status')].value).toBe('Not Enrolled');
    expect(medicare.cells[col('medicare', 'Medicare_PTAN')].required).toBe(false);
    expect(wellmed.cells[col('medicare', 'Medicare_PTAN')]).toMatchObject({ required: true, missing: true });
  });

  it('skips enrollments whose provider or location is gone; blank assignment if none', async () => {
    const s = await loadSnapshot();
    s.providers = s.providers.filter((p) => p.provider_id !== 'sample-prov-2');
    expect(joinRows(s, 'medicare').map((r) => r.payer.payer_id)).toEqual(['wellmed']);
    s.assignments = [];
    const t = buildRoster(s, 'medicare');
    expect(t.rows[0].cells[col('medicare', 'Accepting_New_Medicare_Patients_YN')]).toMatchObject({ value: '', missing: true });
  });

  it('logs exports with counts only', async () => {
    const t = buildRoster(await loadSnapshot(), 'tx_medicaid');
    await logRosterExport(t, 'CSV');
    const log = (await db.audit_log.toArray()).filter((l) => l.action_type === 'BULK_ROSTER_EXPORT');
    expect(log).toHaveLength(1);
    expect(log[0].entity_label).toContain('2 rows (CSV)');
    expect(JSON.stringify(log[0])).not.toContain('SAMPLE-Rivera');
  });

  it('names files by preset and date', () => {
    expect(rosterFileName('tx_medicaid', new Date(2026, 11, 19))).toBe('roster-tx-medicaid-2026-12-19.csv');
  });

  it('filters rows to picked provider-at-location pairs and lists providers per location', async () => {
    const s = await loadSnapshot();
    const picked = new Set([pairKey('sample-prov-1', 'sample-loc-1')]);
    expect(joinRows(s, 'tx_medicaid', undefined, { pairs: picked }).map((r) => r.payer.payer_id)).toEqual(['tmhp']);
    expect(buildRoster(s, 'tx_medicaid', undefined, { pairs: new Set() }).rows).toHaveLength(0);
    const opts = scopeOptions(s);
    expect(opts.map((o) => o.location.location_id).sort()).toEqual(['sample-loc-1', 'sample-loc-2']);
    const loc1 = opts.find((o) => o.location.location_id === 'sample-loc-1')!;
    expect(loc1.providers.map((p) => p.provider.provider_id).sort()).toEqual(['sample-prov-1', 'sample-prov-3']);
  });

  it('builds one roster per payer in its own layout; Triwest starts with no columns', async () => {
    const s = await loadSnapshot();
    const pay = (id: string) => s.payers.find((p) => p.payer_id === id)!;
    const aetna = buildPayerRoster(s, pay('aetna'))!;
    expect(aetna.headers[0]).toBe('Update_Type');
    expect(aetna.rows.map((r) => r.key)).toEqual(['sample-prov-1|sample-loc-1|aetna']);
    expect(aetna.fileStem).toBe('aetna');
    // Unenrolled rows keep the payer (Payer_MCO_Name filled) with a blank action.
    const sup = buildPayerRoster(s, pay('superior'), undefined, { unenrolled: true })!;
    expect(sup.title).toBe('Superior (TX)');
    const blank = sup.rows.filter((r) => r.label.endsWith('No enrollment'));
    expect(blank).toHaveLength(3);
    expect(blank.every((r) => r.cells[sup.headers.indexOf('Payer_MCO_Name')].value === 'Superior')).toBe(true);
    expect(blank.every((r) => r.cells[0].value === '')).toBe(true);
    expect(buildPayerRoster(s, pay('triwest'))).toBeNull();
    const custom = buildPayerRoster(s, { ...pay('triwest'), layout: { columns: ['Provider_Last_Name'], required: [] } }, undefined, { unenrolled: true })!;
    expect(custom.headers).toEqual(['Provider_Last_Name']);
    expect(custom.rows).toHaveLength(4);
  });

  it('packages one CSV, or a zip with one CSV per payer', async () => {
    const s = await loadSnapshot();
    const now = new Date(2026, 11, 21);
    const pay = (id: string) => buildPayerRoster(s, s.payers.find((p) => p.payer_id === id)!)!;
    expect((await packageRosterCsv([pay('aetna')], now)).name).toBe('roster-aetna-2026-12-21.csv');
    const z = await packageRosterCsv([pay('aetna'), pay('tmhp')], now);
    expect(z.name).toBe('roster-payers-2026-12-21.zip');
    const zip = await JSZip.loadAsync(await z.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(['roster-aetna-2026-12-21.csv', 'roster-tmhp-2026-12-21.csv']);
  });
});
