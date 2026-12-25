import { db } from './db';
import type { Payer, PayerLayout, PayerPreset } from '../model/types';
import { newId } from '../model/id';
import { upsert } from './repo';

const seed = (payer_id: string, name: string, category: string, preset: PayerPreset, state: string, i: number): Payer => ({
  payer_id, name, category, preset, is_custom: false, sort_order: i, state,
});

export const SEED_PAYERS: Payer[] = [
  ['aetna', 'Aetna', 'Commercial / MA', 'commercial', ''],
  ['amerigroup', 'Amerigroup (Wellpoint)', 'Medicaid MCO / Dual', 'tx_medicaid', 'TX'],
  ['bcbs', 'BCBS', 'Commercial / MA', 'commercial', ''],
  ['bsw', 'BSW (First Care)', 'Commercial / Medicaid', 'commercial', 'TX'],
  ['cigna', 'Cigna', 'Commercial', 'commercial', ''],
  ['medicare', 'Medicare', 'Medicare FFS / PECOS', 'medicare', ''],
  ['molina', 'Molina', 'Medicaid MCO / Marketplace', 'tx_medicaid', 'TX'],
  ['multiplan', 'Multiplan', 'PPO / Network', 'commercial', ''],
  ['superior', 'Superior', 'Medicaid MCO', 'tx_medicaid', 'TX'],
  ['tmhp', 'TMHP', 'Texas Medicaid FFS', 'tx_medicaid', 'TX'],
  ['tricare', 'Tricare', 'Government / Military', 'commercial', ''],
  ['triwest', 'Triwest Healthcare Alliance', 'VA CCN / Tricare', 'none', ''],
  ['uhc', 'UHC', 'Commercial / MA / Medicaid', 'commercial', ''],
  ['wellmed', 'Wellmed', 'Medicare Advantage / IPA', 'medicare', ''],
].map(([id, n, c, p, st], i) => seed(id, n, c, p as PayerPreset, st, i));

/** Adds any missing seed payers; never overwrites user edits to existing ones. */
export async function seedPayers(): Promise<void> {
  await db.transaction('rw', db.payers, async () => {
    const existing = new Set(await db.payers.toCollection().primaryKeys());
    const missing = SEED_PAYERS.filter((p) => !existing.has(p.payer_id));
    if (missing.length) await db.payers.bulkAdd(missing);
  });
}

/** Two-letter US state code, upper-cased; anything else becomes '' (any state). */
export const normState = (s: string): string => (/^[a-z]{2}$/i.test(s.trim()) ? s.trim().toUpperCase() : '');

export async function addCustomPayer(name: string, category: string, preset: PayerPreset, state = ''): Promise<Payer> {
  const max = (await db.payers.orderBy('sort_order').last())?.sort_order ?? SEED_PAYERS.length - 1;
  const payer: Payer = {
    payer_id: `custom-${newId()}`, name: name.trim(), category: category.trim(), preset,
    is_custom: true, sort_order: Math.max(max + 1, SEED_PAYERS.length), state: normState(state),
  };
  await upsert('payers', payer, 'ui');
  return payer;
}

/** Saves (or with null, resets) a payer's own roster layout. Audited like any payer edit. */
export async function savePayerLayout(payer_id: string, layout: PayerLayout | null): Promise<void> {
  const p = await db.payers.get(payer_id);
  if (!p) return;
  const next: Payer = { ...p };
  if (layout) next.layout = { columns: [...layout.columns], required: layout.required.filter((c) => layout.columns.includes(c)) };
  else delete next.layout;
  await upsert('payers', next, 'ui');
}
