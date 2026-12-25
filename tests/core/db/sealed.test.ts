import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, restoreBackup } from '../../../src/backup/backup';
import { LockedError, changePasscode, lock, resetWithCode, setRecoveryCode, setupPasscode, unlock } from '../../../src/core/crypto/keyring';
import { HubDB, db } from '../../../src/core/db/db';
import { seedPayers } from '../../../src/core/db/payers';
import { ENTITY_TABLES } from '../../../src/core/db/repo';
import { countReadable, sealExisting } from '../../../src/core/db/seal-existing';
import { PLAIN_META } from '../../../src/core/db/sealed';
import { attachFile } from '../../../src/credentialing/documents/store';
import { saveTemplate } from '../../../src/forms/pdf/store';
import { loadSampleData } from '../../../src/sample/sample-data';
import { unlocked } from '../../unlocked';

/** The database as it is on disk: a second connection without the encryption layer. */
async function onDisk<T>(use: (raw: Dexie) => Promise<T>): Promise<T> {
  const raw = await new Dexie(db.name).open();
  try { return await use(raw); } finally { raw.close(); }
}
const diskRows = () => onDisk(async (raw) => Object.fromEntries(await Promise.all(raw.tables.map(async (t) => [t.name, await t.toArray()] as const))));
const appRows = async () => Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()] as const)));
/** File bytes as plain numbers: jsdom and Node each have their own Uint8Array, which toEqual tells apart. */
const comparable = (rows: Record<string, unknown[]>) => JSON.parse(JSON.stringify(rows, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v)));

beforeEach(unlocked);
afterEach(lock);

describe('records on disk', () => {
  beforeEach(async () => {
    await seedPayers();
    await loadSampleData();
    await saveTemplate({ name: 'SAMPLE form', file_name: 'sample.pdf', pdf_bytes: new Uint8Array([1, 2, 250]), mapping: {} });
    await attachFile({ owner_type: 'provider', owner_id: 'sample-prov-1' }, 'CV', 'sample-cv.pdf', new Uint8Array([4, 5, 6]));
    await db.meta.put({ key: 'renewal_status', value: { 'sample-prov-1|dea_exp': 'Requested' } });
  });

  it('hold only ids, sort fields and ciphertext in every table', async () => {
    const allowed: Record<string, string[]> = {
      providers: ['provider_id'], locations: ['location_id'], assignments: ['provider_id', 'location_id'], enrollments: ['provider_id', 'location_id', 'payer_id'],
      payers: ['payer_id', 'sort_order'], audit_log: ['log_id', 'timestamp'], meta: ['key'], pdf_templates: ['template_id'], sheet_templates: ['template_id'], logins: ['login_id', 'provider_id'],
      doc_files: ['file_id', 'owner_id'], doc_blobs: ['file_id'],
    };
    const disk = await diskRows();
    expect(Object.keys(disk).sort()).toEqual(Object.keys(allowed).sort());
    for (const [t, rows] of Object.entries(disk)) {
      if (t !== 'sheet_templates') expect(rows.length, t).toBeGreaterThan(0);
      for (const r of rows) if (!(t === 'meta' && PLAIN_META.has(r.key))) expect(Object.keys(r).sort(), t).toEqual([...allowed[t], 'ct', 'e', 'iv'].sort());
    }
    const p = (await db.providers.get('sample-prov-1'))!;
    const text = JSON.stringify(disk);
    for (const v of [p.legal_last_name, p.individual_npi, p.dob, p.primary_license_number]) {
      expect(v).toBeTruthy();
      expect(text).not.toContain(v);
    }
  });

  it('read the same through every kind of query', async () => {
    const all = await db.providers.toArray();
    expect(all.every((p) => p.legal_last_name)).toBe(true);
    expect(await db.providers.filter((p) => p.provider_id === 'sample-prov-1').toArray()).toEqual([await db.providers.get('sample-prov-1')]);
    expect((await db.payers.orderBy('sort_order').last())!.name).toBe('Wellmed');
    const times = (await db.audit_log.orderBy('timestamp').reverse().toArray()).map((e) => e.timestamp);
    expect(times).toEqual([...times].sort().reverse());
    expect((await db.enrollments.where({ provider_id: 'sample-prov-1', location_id: 'sample-loc-1' }).toArray()).every((e) => !!e.status)).toBe(true);
    expect(Array.from((await db.pdf_templates.toArray())[0].pdf_bytes)).toEqual([1, 2, 250]);
    await db.providers.toCollection().modify({ degree: 'DO' });
    expect((await db.providers.toArray()).map((p) => p.degree)).toEqual(all.map(() => 'DO'));
    expect(JSON.stringify(await diskRows())).not.toContain('"degree"');
  });

  it('can’t be read or written while locked', async () => {
    const p = (await db.providers.get('sample-prov-1'))!;
    lock();
    await expect(db.providers.toArray()).rejects.toThrow(LockedError);
    await expect(db.providers.get('sample-prov-1')).rejects.toThrow(LockedError);
    await expect(db.providers.put(p)).rejects.toThrow(LockedError);
  });

  it('can’t be swapped: a record moved to another id does not open', async () => {
    await onDisk(async (raw) => {
      const [a, b] = await raw.table('providers').bulkGet(['sample-prov-1', 'sample-prov-2']);
      await raw.table('providers').put({ ...b, iv: a.iv, ct: a.ct });
    });
    await expect(db.providers.get('sample-prov-2')).rejects.toThrow();
  });

  it('stay readable after a passcode change and a reset with the recovery code', async () => {
    const before = await appRows();
    await setRecoveryCode('ABCD-EFGH-JKMN-PQRS-TVWX-YZ23');
    expect(await changePasscode('long enough', 'second passcode')).toBe(true);
    lock();
    expect(await resetWithCode('abcd efgh jkmn pqrs tvwx yz23', 'third passcode')).toBe(true);
    lock();
    expect(await unlock('third passcode')).toBe(true);
    expect({ ...(await appRows()), meta: 0 }).toEqual({ ...before, meta: 0 });
  });

  it('go into a backup readable and come back encrypted under another browser’s key', async () => {
    const before = await db.providers.toArray();
    const file = await exportBackup('backup pass');
    lock();
    await db.delete();
    await db.open();
    await setupPasscode('another browser');
    expect(await restoreBackup(file, 'backup pass')).toMatchObject({ ok: true });
    const strip = (rows: typeof before) => rows.map((p) => ({ ...p, ssn_encrypted: !!p.ssn_encrypted }));
    expect(strip(await db.providers.toArray())).toEqual(strip(before));
    expect(await countReadable()).toBe(0);
  });
});

/** Turns the database into what version 5 left behind: same rows, not encrypted. */
async function asBefore(): Promise<Record<string, unknown[]>> {
  const rows = await appRows();
  await onDisk((raw) => raw.transaction('rw', raw.tables, async () => {
    for (const t of raw.tables) { await t.clear(); await t.bulkAdd(rows[t.name]); }
  }));
  return rows;
}

describe('records saved before encryption', () => {
  beforeEach(async () => {
    await seedPayers();
    await loadSampleData();
    await saveTemplate({ name: 'SAMPLE form', file_name: 'sample.pdf', pdf_bytes: new Uint8Array([9, 8, 7]), mapping: {} });
  });

  it('open as before, and are all encrypted by one pass with nothing changed', async () => {
    const before = await asBefore();
    expect(JSON.stringify(await diskRows())).toContain('SAMPLE-Rivera');
    expect(comparable(await appRows())).toEqual(comparable(before));
    const n = await countReadable();
    expect(n).toBeGreaterThan(20);
    expect(await sealExisting()).toBe(n);
    expect(await countReadable()).toBe(0);
    expect(comparable(await appRows())).toEqual(comparable(before));
    expect(JSON.stringify(await diskRows())).not.toContain('SAMPLE-Rivera');
    expect(await sealExisting()).toBe(0);
  });

  it('all stay as they were when one of them can’t be carried over exactly', async () => {
    const before = await asBefore();
    await onDisk((raw) => raw.table('providers').put({ provider_id: 'odd', legal_last_name: 'SAMPLE', when: new Date(0) })); // a date would come back as text
    const disk = await diskRows();
    await expect(sealExisting()).rejects.toThrow('did not come back the same');
    expect(await diskRows()).toEqual(disk);
    await onDisk((raw) => raw.table('providers').delete('odd'));
    expect(comparable(await appRows())).toEqual(comparable(before));
  });

  it('a plain record an old tab adds later is caught at the next unlock', async () => {
    await onDisk((raw) => raw.table('providers').put({ provider_id: 'late', legal_last_name: 'SAMPLE-Late' }));
    expect(await countReadable()).toBe(1);
    expect(await sealExisting()).toBe(1);
    expect((await db.providers.get('late'))!.legal_last_name).toBe('SAMPLE-Late');
  });
});

it('a version 5 database opens while locked, then is encrypted', async () => {
  const name = 'upgrade-v6-test';
  await Dexie.delete(name);
  const old = new Dexie(name);
  old.version(5).stores({
    providers: 'provider_id, individual_npi, caqh_id, legal_last_name', locations: 'location_id',
    assignments: '[provider_id+location_id], provider_id, location_id', enrollments: '[provider_id+location_id+payer_id], provider_id, location_id, payer_id',
    payers: 'payer_id, sort_order', audit_log: 'log_id, timestamp, entity_id', meta: 'key',
    pdf_templates: 'template_id, name', sheet_templates: 'template_id, name', logins: 'login_id, provider_id',
  });
  await old.table('providers').put({ provider_id: 'p', legal_last_name: 'SAMPLE', individual_npi: '1' });
  old.close();
  lock();
  const next = new HubDB(name);
  await next.open();
  expect(next.verno).toBe(7);
  expect(await next.providers.toArray()).toEqual([{ provider_id: 'p', legal_last_name: 'SAMPLE', individual_npi: '1' }]);
  expect(next.providers.schema.indexes.map((i) => i.name)).toEqual(['e']);
  next.close();
  await Dexie.delete(name);
});

it('covers every table that holds records', () => {
  for (const t of ENTITY_TABLES) expect(db.table(t).schema.idxByName.e, t).toBeTruthy();
});
