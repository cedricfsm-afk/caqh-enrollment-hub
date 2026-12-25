import { db } from '../../core/db/db';
import { SEED_PAYERS } from '../../core/db/payers';
import { logBatch, upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import type { Payer } from '../../core/model/types';
import { planPayers, type PayerInput } from './plan';

/** Changes whenever the outcome of a save would: compared with the preview just before saving. */
export const payerStamp = (input: PayerInput, payers: Payer[]): string => JSON.stringify(planPayers(input, payers).map((r) => [r.row, r.kind, r.saves, r.payer]));

/** Adds the previewed payers in one transaction, under one batch_id. Existing payers are never touched. */
export async function savePayers(input: PayerInput, fileName: string, stamp: string): Promise<number> {
  return db.transaction('rw', db.payers, db.audit_log, async () => {
    const payers = await db.payers.orderBy('sort_order').toArray();
    if (payerStamp(input, payers) !== stamp) throw new Error('Your payers changed since this preview. Check the rows again, then add them.');
    const adding = planPayers(input, payers).filter((r) => r.saves);
    const batchId = newId();
    let order = Math.max(payers.at(-1)?.sort_order ?? 0, SEED_PAYERS.length - 1);
    for (const r of adding) {
      await upsert('payers', { ...r.payer!, payer_id: `custom-${newId()}`, sort_order: ++order }, 'import', undefined, batchId);
    }
    if (adding.length) {
      await logBatch('BULK_PAYER_IMPORT', batchId, `${adding.length} payer${adding.length === 1 ? '' : 's'} from ${fileName}`, 'import',
        [{ field: 'payers added', before: null, after: adding.length }]);
    }
    return adding.length;
  });
}
