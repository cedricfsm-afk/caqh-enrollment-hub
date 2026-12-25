import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { addCustomPayer, savePayerLayout, seedPayers } from '../../../src/core/db/payers';
import { unlocked } from '../../unlocked';

beforeEach(async () => {
  await unlocked();
});

const EXPECTED: Array<[string, string, string]> = [
  ['Aetna', 'Commercial / MA', 'commercial'],
  ['Amerigroup (Wellpoint)', 'Medicaid MCO / Dual', 'tx_medicaid'],
  ['BCBS', 'Commercial / MA', 'commercial'],
  ['BSW (First Care)', 'Commercial / Medicaid', 'commercial'],
  ['Cigna', 'Commercial', 'commercial'],
  ['Medicare', 'Medicare FFS / PECOS', 'medicare'],
  ['Molina', 'Medicaid MCO / Marketplace', 'tx_medicaid'],
  ['Multiplan', 'PPO / Network', 'commercial'],
  ['Superior', 'Medicaid MCO', 'tx_medicaid'],
  ['TMHP', 'Texas Medicaid FFS', 'tx_medicaid'],
  ['Tricare', 'Government / Military', 'commercial'],
  ['Triwest Healthcare Alliance', 'VA CCN / Tricare', 'none'],
  ['UHC', 'Commercial / MA / Medicaid', 'commercial'],
  ['Wellmed', 'Medicare Advantage / IPA', 'medicare'],
];

describe('payers', () => {
  it('seeds 14 in build-plan order', async () => {
    await seedPayers();
    const rows = await db.payers.orderBy('sort_order').toArray();
    expect(rows.map((p) => [p.name, p.category, p.preset])).toEqual(EXPECTED);
    expect(rows.every((p) => !p.is_custom)).toBe(true);
  });

  it('seeding twice still gives 14', async () => {
    await seedPayers();
    await seedPayers();
    expect(await db.payers.count()).toBe(14);
  });

  it('custom payer has is_custom true and persists after seed rerun', async () => {
    await seedPayers();
    const p = await addCustomPayer('Baylor Scott Health Plan', 'Commercial', 'commercial');
    expect(p.is_custom).toBe(true);
    await seedPayers();
    const all = await db.payers.orderBy('sort_order').toArray();
    expect(all).toHaveLength(15);
    expect(all[14].name).toBe('Baylor Scott Health Plan');
  });

  it('TX-only payers carry state TX; others serve any state', async () => {
    await seedPayers();
    const tx = (await db.payers.toArray()).filter((p) => p.state === 'TX').map((p) => p.payer_id).sort();
    expect(tx).toEqual(['amerigroup', 'bsw', 'molina', 'superior', 'tmhp']);
  });

  it('custom payers can be in any state (bad codes fall back to any)', async () => {
    await seedPayers();
    expect((await addCustomPayer('SAMPLE Sooner Health', 'Medicaid MCO', 'tx_medicaid', 'ok')).state).toBe('OK');
    expect((await addCustomPayer('SAMPLE Anywhere', 'Commercial', 'commercial', 'Texas')).state).toBe('');
  });

  it('saves and resets a payer layout, keeping required inside columns', async () => {
    await seedPayers();
    await savePayerLayout('cigna', { columns: ['Provider_Last_Name', 'DOB'], required: ['DOB', 'Gender'] });
    expect((await db.payers.get('cigna'))?.layout).toEqual({ columns: ['Provider_Last_Name', 'DOB'], required: ['DOB'] });
    await savePayerLayout('cigna', null);
    expect((await db.payers.get('cigna'))?.layout).toBeUndefined();
  });
});
