import { beforeEach, describe, expect, it } from 'vitest';
import { revertBatch } from '../../../src/credentialing/audit/audit';
import { db } from '../../../src/core/db/db';
import { blankLocation } from '../../../src/core/model/factories';
import type { Location } from '../../../src/core/model/types';
import { planW9s, startW9s, type W9Card } from '../../../src/imports/w9/plan';
import type { W9Values } from '../../../src/imports/w9/read';
import { saveW9s, w9Stamp } from '../../../src/imports/w9/save';
import { unlocked } from '../../unlocked';

const W9: W9Values = { name: 'SAMPLE Group LLC', dba: 'SAMPLE Clinic', tax_class: 'S corporation', ein: '991234567', street: '900 Example Tower, Suite 12', city: 'Austin', state: 'TX', zip: '78701' };
const north: Location = {
  ...blankLocation('n'), service_location_name: 'SAMPLE North', group_name: 'SAMPLE Group LLC', ein_tin: '991234567',
  service_address_1: '1 Elm St', service_city: 'Austin', service_state: 'TX', service_zip: '78758',
};
const south: Location = { ...north, location_id: 's', service_location_name: 'SAMPLE South' };
const start = (v: Partial<W9Values>, have: Location[]) => startW9s([{ file: 'a.pdf', values: { ...W9, ...v }, notes: [] }], have)[0];
const one = (c: W9Card, have: Location[]) => planW9s([c], have)[0];

describe('where a W-9 goes', () => {
  it('a new Tax ID is a new facility', () => expect(start({}, []).target).toBe('new'));
  it('a known Tax ID goes to its facility', () => expect(start({}, [north]).target).toBe('n'));
  it('a Tax ID with several facilities goes to all of them', () => expect(start({}, [north, south]).target).toBe('all'));
  it('a facility with the same name and no Tax ID is a match', () => expect(start({}, [{ ...north, ein_tin: '' }]).target).toBe('n'));
  it('the same name with another Tax ID is left to the user', () => {
    const c = start({ ein: '888888888' }, [north]);
    expect(c.target).toBe('');
    expect(one(c, [north])).toMatchObject({ saves: false });
    expect(one(c, [north]).notes.join(' ')).toMatch(/another Tax ID/);
  });
  it('leaves terminated facilities alone', () => expect(start({}, [{ ...north, status: 'Terminated' }, south]).target).toBe('s'));
  it('a second W-9 for the same new Tax ID is skipped', () => {
    const file = { file: 'a.pdf', values: W9, notes: [] };
    expect(startW9s([file, { ...file, file: 'b.pdf' }], []).map((c) => c.target)).toEqual(['new', 'skip']);
  });
});

describe('what is written', () => {
  it('puts the address in correspondence, not where patients are seen', () => {
    const [w] = one(start({}, []), []).writes;
    expect(w).toMatchObject({
      group_name: 'SAMPLE Group LLC', dba_name: 'SAMPLE Clinic', tax_classification: 'S corporation', ein_tin: '991234567', service_address_1: '',
      correspondence_address_same: 'No', correspondence_address_1: '900 Example Tower, Suite 12', correspondence_city: 'Austin', correspondence_state: 'TX', correspondence_zip: '78701',
    });
  });
  it('splits the suite when it is the service address', () =>
    expect(one({ ...start({}, []), address: 'service' }, []).writes[0]).toMatchObject({ service_address_1: '900 Example Tower', service_address_2: 'Suite 12', service_zip: '78701', billing_address_1: '900 Example Tower' }));
  it('can be the billing and pay-to address', () =>
    expect(one({ ...start({}, []), address: 'billing' }, []).writes[0]).toMatchObject({ billing_address_same: 'No', billing_city: 'Austin', payto_address_1: '900 Example Tower, Suite 12', payto_zip: '78701', correspondence_address_1: '' }));
  it('can leave the address out', () =>
    expect(one({ ...start({}, []), address: 'none' }, []).writes[0]).toMatchObject({ correspondence_address_1: '', service_address_1: '' }));
  it('fills blanks, and keeps typed values unless the W-9 is picked', () => {
    const have = [{ ...north, group_name: 'SAMPLE Old Name LLC' }];
    const card = start({}, have);
    const kept = one(card, have);
    expect(kept.writes[0]).toMatchObject({ group_name: 'SAMPLE Old Name LLC', dba_name: 'SAMPLE Clinic', service_address_1: '1 Elm St' });
    expect(kept.conflicts).toEqual([expect.objectContaining({ field: 'group_name', current: 'SAMPLE Old Name LLC', incoming: 'SAMPLE Group LLC' })]);
    expect(one({ ...card, replace: true }, have).writes[0].group_name).toBe('SAMPLE Group LLC');
  });
  it('all of a group: every facility, but never one service address for all', () => {
    const card = start({}, [north, south]);
    expect(one(card, [north, south]).writes.map((l) => l.location_id)).toEqual(['n', 's']);
    expect(one({ ...card, address: 'service' }, [north, south])).toMatchObject({ saves: false, errors: [expect.stringMatching(/service address/)] });
  });
  it('all of a group stops when a corrected Tax ID fits none', () => {
    const card = start({}, [north, south]);
    expect(one({ ...card, values: { ...card.values, name: 'SAMPLE Else LLC', ein: '777777777' } }, [north, south])).toMatchObject({ saves: false, errors: [expect.stringMatching(/Pick where/)] });
  });
  it.each([[{ ein: '12' }, /9 digits/], [{ state: 'Tejas' }, /not a state/], [{ name: '', dba: '' }, /name/]])('stops at %o', (v, error) =>
    expect(one(start(v, []), [])).toMatchObject({ saves: false, errors: [expect.stringMatching(error)] }));
  it('two W-9s for one facility add up', () => {
    const cards = startW9s([{ file: 'a', values: { ...W9, dba: '' }, notes: [] }, { file: 'b', values: W9, notes: [] }], [north]);
    const plan = planW9s(cards, [north]);
    expect(plan[1].writes[0]).toMatchObject({ tax_classification: 'S corporation', dba_name: 'SAMPLE Clinic' });
  });
});

describe('saving', () => {
  beforeEach(async () => { await unlocked(); await Promise.all([db.locations.clear(), db.audit_log.clear()]); });
  it('saves in one batch that can be undone', async () => {
    await db.locations.add(north);
    const cards = startW9s([{ file: 'a', values: W9, notes: [] }, { file: 'b', values: { ...W9, name: 'SAMPLE New LLC', dba: '', ein: '777777777' }, notes: [] }], [north]);
    const r = await saveW9s(cards, w9Stamp(cards, [north]));
    expect(r).toMatchObject({ added: 1, updated: 1 });
    expect((await db.locations.toArray()).map((l) => l.ein_tin).sort()).toEqual(['777777777', '991234567']);
    const batch = (await db.audit_log.toArray()).find((a) => a.action_type === 'BULK_LOCATION_IMPORT')!;
    await revertBatch(batch.log_id);
    expect(await db.locations.toArray()).toEqual([north]);
  });
  it('stops when a facility changed after the preview', async () => {
    await db.locations.add(north);
    const cards = startW9s([{ file: 'a', values: W9, notes: [] }], [north]);
    const stamp = w9Stamp(cards, [north]);
    await db.locations.put({ ...north, dba_name: 'SAMPLE Other' });
    await expect(saveW9s(cards, stamp)).rejects.toThrow(/changed/);
  });
});
