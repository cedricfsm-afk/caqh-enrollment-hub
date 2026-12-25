import { beforeEach, describe, expect, it } from 'vitest';
import { revertBatch } from '../../../src/credentialing/audit/audit';
import { db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { upsert } from '../../../src/core/db/repo';
import { planRows } from '../../../src/imports/enrollments/plan';
import { loadHubData } from '../../../src/imports/enrollments/save';
import { blankEnrollment } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';
import { PAYER_TEMPLATE_HEADERS, pastedRows, planPayers, readLayout, readUrl, type Decisions } from '../../../src/imports/payers/plan';
import { payerStamp, savePayers } from '../../../src/imports/payers/save';
import { unlocked } from '../../unlocked';

let payers: Payer[];
beforeEach(async () => {
  localStorage.clear();
  await unlocked();
  await seedPayers();
  payers = await db.payers.orderBy('sort_order').toArray();
});
const list = (...names: string[]) => names.map((n) => [n]);
const plan = (rows: string[][], decisions: Decisions = {}) => planPayers({ rows, decisions }, payers);
const save = async (rows: string[][], decisions: Decisions = {}) => {
  const now = await db.payers.orderBy('sort_order').toArray();
  return savePayers({ rows, decisions }, 'test.csv', payerStamp({ rows, decisions }, now));
};

describe('sorting payer rows', () => {
  it('Wellpoint and the other built-in names add no duplicate', () => {
    const rows = plan(list('Wellpoint', 'aetna', 'United Healthcare', 'Blue Cross Blue Shield of Texas', 'TMHP'));
    expect(rows.map((r) => r.kind)).toEqual(Array(5).fill('Skip'));
    expect(rows[0].why).toBe('Already in the app as Amerigroup (Wellpoint).');
  });

  it('asks about look-alikes and only adds the ones the user calls different', () => {
    const rows = plan(list('Aetna Better Health', 'Multiplam', 'Ambetter', 'UMC'), { 1: 'add', 2: 'skip' });
    expect(rows.map((r) => [r.kind, r.saves])).toEqual([['Check', true], ['Check', false], ['Add', true], ['Add', true]]);
    expect(plan(list('Aetna Better Health'))[0]).toMatchObject({ why: 'Looks like Aetna.', saves: false });
  });

  it('checks a known name in another state, and other names that belong to a saved payer', () => {
    const H = ['Payer_Name', 'State', 'Aliases'];
    expect(plan([H, ['Molina', 'Oklahoma', '']])[0]).toMatchObject({ kind: 'Check', state: 'OK', why: 'Molina is in the app for TX.' });
    expect(plan([H, ['Molina', 'TX', '']])[0].kind).toBe('Skip');
    expect(plan([H, ['Zenith Plan', '', 'Wellpoint']])[0].why).toBe('One of its other names belongs to Amerigroup (Wellpoint).');
  });

  it('reads every template column, starts the layout blank, and reports bad cells', () => {
    const rows = plan([[...PAYER_TEMPLATE_HEADERS, 'Color'],
      ['Ambetter', 'Marketplace', 'HMO', 'texas', 'Ambetter TX; Ambetter TX, Celtic', 'www.example.com/login', 'Portal', 'SAMPLE note', 'red'],
      ['Ambetter TX', '', '', '', '', '', '', '', ''],
      ['', 'x', '', '', '', '', '', '', ''], ['Oscar', '', '', 'TX, OK', '', '', '', '', ''], ['Oscar', '', '', '', '', 'javascript:alert(1)', '', '', '']]);
    expect(rows[0].payer).toEqual({
      name: 'Ambetter', category: 'Marketplace', preset: 'none', is_custom: true, state: 'TX', aliases: ['Ambetter TX', 'Celtic'],
      payer_type: 'HMO', submission_channel: 'Portal', notes: 'SAMPLE note', portal_url: 'https://www.example.com/login',
    });
    expect(rows[1]).toMatchObject({ kind: 'Skip', why: 'Same payer as row 2.' });
    expect(rows.slice(2).map((r) => r.kind)).toEqual(['Error', 'Error', 'Error']);
    expect(readLayout([['Payer', 'Color']]).ignored).toEqual(['Color']);
  });

  it('keeps commas in a plain pasted list, and accepts only web addresses', () => {
    const text = '• Oscar Health, Inc.\nAmbetter, LLC';
    expect(pastedRows(text, text.split('\n').map((l) => l.split(',')))).toEqual([['Oscar Health, Inc.'], ['Ambetter, LLC']]);
    expect([readUrl('data:text/html,x'), readUrl('soon'), readUrl('')]).toEqual([null, null, '']);
  });
});

describe('saving payers', () => {
  it('adds in order, leaves the 14 untouched, and one undo restores the exact prior data', async () => {
    const before = JSON.stringify(await db.payers.toArray());
    expect(await save(list('Ambetter', 'Wellpoint', 'Oscar'))).toBe(2);
    const now = await db.payers.orderBy('sort_order').toArray();
    expect(JSON.stringify(now.slice(0, 14))).toBe(JSON.stringify(payers));
    expect(now.slice(14).map((p) => [p.name, p.sort_order, p.preset])).toEqual([['Ambetter', 14, 'none'], ['Oscar', 15, 'none']]);
    const head = (await db.audit_log.toArray()).find((e) => e.action_type === 'BULK_PAYER_IMPORT')!;
    expect(await revertBatch(head.log_id)).toEqual({ ok: true, undone: 2, kept: 0 });
    expect(JSON.stringify(await db.payers.toArray())).toBe(before);
  });

  it('undo keeps a payer that enrollments use', async () => {
    await save(list('Ambetter', 'Oscar'));
    const oscar = (await db.payers.toArray()).find((p) => p.name === 'Oscar')!;
    await upsert('enrollments', blankEnrollment('p1', 'l1', oscar.payer_id), 'ui');
    const head = (await db.audit_log.toArray()).find((e) => e.action_type === 'BULK_PAYER_IMPORT')!;
    expect(await revertBatch(head.log_id)).toEqual({ ok: true, undone: 1, kept: 1 });
    expect(await db.payers.get(oscar.payer_id)).toBeDefined();
  });

  it('saves nothing when payers changed after the preview', async () => {
    const stamp = payerStamp({ rows: list('Ambetter'), decisions: {} }, payers);
    await save(list('Ambetter'));
    await expect(savePayers({ rows: list('Ambetter'), decisions: {} }, 'x', stamp)).rejects.toThrow(/changed since/);
    expect(await db.payers.count()).toBe(15);
  });

  it('the enrollments import finds an added payer by its other name', async () => {
    await save([['Payer', 'Aliases'], ['Ambetter', 'Celtic Insurance']]);
    const r = planRows({ rows: [['Celtic Insurance']], headerRow: 0, columns: { payer_name: 0 }, words: {}, picks: {}, date1904: false }, await loadHubData());
    expect(r[0].payer).toBe('Ambetter');
  });
});
