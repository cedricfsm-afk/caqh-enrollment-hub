import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { HubDB } from '../../../src/core/db/db';

describe('Dexie v4 upgrade', () => {
  it('strips dashes from saved Tax IDs and keeps everything else', async () => {
    const name = 'upgrade-v4-test';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(3).stores({
      providers: 'provider_id, individual_npi, caqh_id, legal_last_name', locations: 'location_id',
      assignments: '[provider_id+location_id], provider_id, location_id',
      enrollments: '[provider_id+location_id+payer_id], provider_id, location_id, payer_id',
      payers: 'payer_id, sort_order', audit_log: 'log_id, timestamp, entity_id', meta: 'key',
      pdf_templates: 'template_id, name', sheet_templates: 'template_id, name',
    });
    await old.open();
    await old.table('locations').bulkPut([
      { location_id: 'a', ein_tin: '99-1234567', group_name: 'SAMPLE A' },
      { location_id: 'b', ein_tin: 'Pending', group_name: 'SAMPLE B' },
    ]);
    await old.table('providers').put({ provider_id: 'p', legal_last_name: 'SAMPLE' });
    old.close();
    const db = new HubDB(name);
    await db.open();
    expect(db.verno).toBe(7);
    expect(await db.locations.get('a')).toMatchObject({ ein_tin: '991234567', group_name: 'SAMPLE A' });
    expect((await db.locations.get('b'))?.ein_tin).toBe('Pending');
    expect(await db.providers.count()).toBe(1);
    expect(await db.logins.count()).toBe(0);
    db.close();
    await Dexie.delete(name);
  });
});
