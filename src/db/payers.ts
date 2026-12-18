import { db } from './db';
import type { Payer, PayerPreset } from '../model/types';
import { newId } from '../model/id';
import { upsert } from './repo';

const seed = (payer_id: string, name: string, category: string, preset: PayerPreset, i: number): Payer => ({
  payer_id, name, category, preset, is_custom: false, sort_order: i,
});

export const SEED_PAYERS: Payer[] = [
  ['aetna', 'Aetna', 'Commercial / MA', 'commercial'],
  ['amerigroup', 'Amerigroup (Wellpoint)', 'Medicaid MCO / Dual', 'tx_medicaid'],
  ['bcbs', 'BCBS', 'Commercial / MA', 'commercial'],
  ['bsw', 'BSW (First Care)', 'Commercial / Medicaid', 'commercial'],
  ['cigna', 'Cigna', 'Commercial', 'commercial'],
  ['medicare', 'Medicare', 'Medicare FFS / PECOS', 'medicare'],
  ['molina', 'Molina', 'Medicaid MCO / Marketplace', 'tx_medicaid'],
  ['multiplan', 'Multiplan', 'PPO / Network', 'commercial'],
  ['superior', 'Superior', 'Medicaid MCO', 'tx_medicaid'],
  ['tmhp', 'TMHP', 'Texas Medicaid FFS', 'tx_medicaid'],
  ['tricare', 'Tricare', 'Government / Military', 'commercial'],
  ['triwest', 'Triwest Healthcare Alliance', 'VA CCN / Tricare', 'none'],
  ['uhc', 'UHC', 'Commercial / MA / Medicaid', 'commercial'],
  ['wellmed', 'Wellmed', 'Medicare Advantage / IPA', 'medicare'],
].map(([id, n, c, p], i) => seed(id, n, c, p as PayerPreset, i));

/** Adds any missing seed payers; never overwrites user edits to existing ones. */
export async function seedPayers(): Promise<void> {
  await db.transaction('rw', db.payers, async () => {
    const existing = new Set(await db.payers.toCollection().primaryKeys());
    const missing = SEED_PAYERS.filter((p) => !existing.has(p.payer_id));
    if (missing.length) await db.payers.bulkAdd(missing);
  });
}

export async function addCustomPayer(name: string, category: string, preset: PayerPreset): Promise<Payer> {
  const max = (await db.payers.orderBy('sort_order').last())?.sort_order ?? SEED_PAYERS.length - 1;
  const payer: Payer = {
    payer_id: `custom-${newId()}`, name: name.trim(), category: category.trim(), preset,
    is_custom: true, sort_order: Math.max(max + 1, SEED_PAYERS.length),
  };
  await upsert('payers', payer, 'ui');
  return payer;
}
