// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unlocked } from '../../unlocked';
import { db } from '../../../src/core/db/db';
import { deleteLocation } from '../../../src/core/db/repo';
import { blankEnrollment, blankLocation } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';
import { BLANK_SETUP, CONTRACT_FILE, groupsOf, saveSetup, setupFiles, setupRows } from '../../../src/credentialing/contracts/setup';
import { attachFile, filesOf } from '../../../src/credentialing/documents/store';
import { collectExpirations } from '../../../src/credentialing/expirations/items';
import { updateStoredDate } from '../../../src/credentialing/expirations/store';
import { todayTasks } from '../../../src/credentialing/tasks/items';

const payers = [{ payer_id: 'aetna', name: 'Aetna', category: 'Commercial', sort_order: 1 }, { payer_id: 'cigna', name: 'Cigna', category: 'Commercial', sort_order: 2 }] as Payer[];
const a = { ...blankLocation('a'), group_name: 'SAMPLE Group', ein_tin: '99' };
const b = { ...a, location_id: 'b' };
const alone = { ...blankLocation('c'), group_name: 'SAMPLE Solo' };
const enr = [{ ...blankEnrollment('p', 'b', 'aetna'), status: 'Approved' as const, effective_date_actual: '2026-01-01' }];

describe('contracts and payment setup', () => {
  it('groups locations by Tax ID and skips closed groups', () => {
    expect(groupsOf([a, b, alone]).map((g) => [g.name, g.locations.length])).toEqual([['SAMPLE Group', 2], ['SAMPLE Solo', 1]]);
    expect(groupsOf([{ ...alone, status: 'Terminated' }])).toEqual([]);
  });

  it('says what is missing only when someone is in network', () => {
    const [row] = setupRows({ locations: [a, b], enrollments: enr, payers });
    expect(row).toMatchObject({ gaps: ['Contract', 'EFT', 'ERA', 'EDI'], inNetwork: true });
    const setup = { ...BLANK_SETUP, contract: 'Signed' as const, eft: 'Active' as const, era: 'Sent' as const, edi: 'Not Needed' as const };
    expect(setupRows({ locations: [{ ...a, payer_setup: { aetna: setup, cigna: setup } }, b], enrollments: enr, payers }).map((r) => r.gaps)).toEqual([['ERA'], []]);
  });

  it('puts the renewal in Expirations and on Today, keeps files out of the documents, and survives deleting the location', async () => {
    await unlocked();
    await db.locations.bulkPut([a, b]);
    await saveSetup('a', 'aetna', { ...BLANK_SETUP, contract: 'Signed', renewal: '2027-03-01' });
    await attachFile({ owner_type: 'location', owner_id: 'a', enrollment: { location_id: 'a', payer_id: 'aetna' } }, CONTRACT_FILE, 'c.pdf', new Uint8Array([1]));
    expect(await filesOf('a')).toEqual([]);
    const [item] = collectExpirations([], await db.locations.toArray(), [], '2026-12-26', payers);
    expect(item).toMatchObject({ type: 'Payer Contract', detail: 'Aetna', owner: 'SAMPLE Group', due: '2027-03-01' });
    const today = (locations = [a, b]) => todayTasks({ providers: [], locations, enrollments: [], payers, renewals: {}, expirations: [item] }, '2026-12-26');
    expect(today()).toMatchObject([{ type: 'Expiring credential', what: 'Payer Contract', why: 'Renewal due in 65 days' }]);
    await updateStoredDate(item, '2028-03-01');
    await deleteLocation('a');
    const left = (await db.locations.toArray())[0];
    expect(left.payer_setup!.aetna).toMatchObject({ contract: 'Signed', renewal: '2028-03-01' });
    expect(await setupFiles(groupsOf([left])[0], 'aetna')).toHaveLength(1);
  });
});
