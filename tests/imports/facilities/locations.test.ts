import { beforeEach, describe, expect, it } from 'vitest';
import { revertBatch } from '../../../src/credentialing/audit/audit';
import { db } from '../../../src/core/db/db';
import { readPasted } from '../../../src/imports/enrollments/read';
import { LOCATION_COLUMNS, LOCATION_HEADERS, LOCATION_TEMPLATE, planLocations, splitAddress, type LocationDecisions, type LocationInput } from '../../../src/imports/facilities/plan';
import { locationStamp, saveLocations } from '../../../src/imports/facilities/save';
import { blankAssignment, blankLocation } from '../../../src/core/model/factories';
import type { Location } from '../../../src/core/model/types';
import { LOCATION_FIELDS } from '../../../src/core/model/fields';
import { unlocked } from '../../unlocked';

const north: Location = {
  ...blankLocation('n'), service_location_name: 'SAMPLE North', group_name: 'SAMPLE Group LLC', group_npi: '1333444556', ein_tin: '991234567',
  service_address_1: '1200 Example Parkway', service_address_2: 'Suite 210', service_city: 'Austin', service_state: 'TX', service_zip: '78758', service_phone: '(512) 555-0100',
};
const south: Location = { ...north, location_id: 's', service_location_name: 'SAMPLE South', service_address_1: '9 Lake Ave', service_address_2: '', service_city: 'Boulder', service_state: 'CO', service_zip: '80301' };
const input = (lines: string[], decisions: LocationDecisions = {}): LocationInput => {
  const read = readPasted(lines.join('\n'));
  if (!read.ok) throw new Error(read.error);
  const rows = read.source.sheets[0].rows;
  const headerRow = LOCATION_HEADERS.findRow(rows);
  return { rows, headerRow, columns: LOCATION_HEADERS.suggest(rows[headerRow - 1]), decisions, date1904: false };
};
const plan = (lines: string[], decisions: LocationDecisions = {}, have = [north, south]) => planLocations(input(lines, decisions), have);
const HEAD = 'Clinic Name\tGroup Name\tNPI\tTax ID\tAddress\tCity\tState\tZip Code\tPhone';

describe('columns', () => {
  it('has every Facility Info box once, and reads its own template', () => {
    expect(LOCATION_COLUMNS.map((c) => c.key).sort()).toEqual(LOCATION_FIELDS.map((f) => f.field).sort());
    expect(Object.keys(LOCATION_HEADERS.suggest(LOCATION_TEMPLATE))).toHaveLength(LOCATION_FIELDS.length);
  });
  it('no column name stands for two fields', () => {
    for (const c of LOCATION_COLUMNS) for (const h of [c.header, c.label, ...c.also]) expect([h, LOCATION_HEADERS.suggest([h])]).toEqual([h, { [c.key]: 0 }]);
  });
  it('never offers a field for an SSN', () => expect(LOCATION_HEADERS.suggest(['SSN', 'Owner SSN'])).toEqual({}));
});

it.each([
  ['10 Main St, Denver, CO 80202', { street: '10 Main St', suite: '', city: 'Denver', state: 'CO', zip: '80202' }],
  ['10 Main St, Suite 4, New York, New York 10001-1234', { street: '10 Main St', suite: 'Suite 4', city: 'New York', state: 'NY', zip: '10001-1234' }],
  ['10 Main St, Suite 4, Denver CO 80202', { street: '10 Main St', suite: 'Suite 4', city: 'Denver', state: 'CO', zip: '80202' }],
  ['10 Main St, Suite 4', null],
])('splitAddress %s', (s, parts) => expect(splitAddress(s)).toEqual(parts));

describe('new rows', () => {
  it('reads and cleans a new location', () => {
    const [r] = plan(['Facility Name\tGroup NPI\tEIN\tFull Address\tADA\tLanguages\tPer Claim\tLicense Expiration\tBilling Address\tBilling City\tBilling ZIP',
      'SAMPLE East\t1888777665\t98-7654321\t5 Elm St, Boston, Massachusetts 02110\tno\tEnglish; Spanish\t$1,000,000\t3/4/2028\tPO Box 7\tBoston\t2111']);
    expect(r).toMatchObject({ kind: 'New', saves: true, notes: [] });
    expect(r.location).toMatchObject({
      ein_tin: '987654321', service_address_1: '5 Elm St', service_city: 'Boston', service_state: 'MA', service_zip: '02110', handicap_accessible: 'No', languages: ['English', 'Spanish'],
      group_malpractice_per_claim: '1000000', group_license_exp_date: '2028-03-04', billing_address_same: 'No', billing_address_1: 'PO Box 7', billing_zip: '02111',
    });
    expect(r.location!.confirmed_defaults!.sort()).toEqual(['handicap_accessible', 'languages']);
  });

  it('sees that billing is the service address', () => {
    const [r] = plan(['Clinic\tAddress\tCity\tState\tZIP\tBilling Address\tBilling City\tBilling ZIP', 'SAMPLE East\t5 Elm Street\tBoston\tMA\t02110\t5 Elm St\tBoston\t02110']);
    expect(r.location).toMatchObject({ billing_address_same: 'Yes', billing_address_1: '5 Elm Street', billing_state: 'MA' });
  });

  it('stops wrong rows and says why', () => {
    const rows = plan([HEAD, 'A\t\t123', 'B\t\t\t12345678', 'C\t\t\t\t\t\tZZ', '\t\t\t\t1 Elm St', '\t\t\t111111111']);
    expect(rows.map((r) => r.kind)).toEqual(Array(5).fill('Error'));
    expect(rows[1].notes[0]).toContain('dropped a 0');
    expect(rows[3].notes[0]).toContain('No name, NPI or Tax ID');
  });

  it('leaves out a Tax ID written like an SSN, and never repeats it', () => {
    const [r] = plan([HEAD, 'SAMPLE Solo\t\t\t900-11-2222']);
    expect(r).toMatchObject({ kind: 'New', ein: '', location: { ein_tin: '' } });
    expect(JSON.stringify(r)).not.toMatch(/900-?11-?2222/);
  });

  it('uses a place listed twice once', () => {
    const rows = plan([HEAD, 'SAMPLE East\t\t\t\t5 Elm St\tBoston\tMA\t02110', 'Sample East\t\t\t\t5 Elm Street\tBoston\tMA\t02110']);
    expect(rows.map((r) => [r.kind, r.saves])).toEqual([['New', true], ['Same place', false]]);
  });
});

describe('places already in the app', () => {
  it('fills blank boxes, keeps what is typed, and lists what differs', () => {
    const [r] = plan([`${HEAD}\tFax\tLanguages`, 'SAMPLE North\t\t1333444556\t99-1234567\t1200 Example Pkwy Ste 210\tAustin\tTexas\t78758-1111\t512-555-0199\t5125550101\tFrench']);
    expect(r).toMatchObject({ kind: 'Update', saves: true, location: { location_id: 'n', service_address_1: '1200 Example Parkway', service_phone: '(512) 555-0100', service_fax: '5125550101', languages: ['French'] } });
    expect(r.conflicts.map((c) => c.field)).toEqual(['service_zip', 'service_phone']);
  });

  it('uses the file when told to, or skips', () => {
    const line = [HEAD, 'SAMPLE North\t\t\t\t\t\t\t\t512-555-0199'];
    expect(plan(line)[0]).toMatchObject({ kind: 'Update', saves: false });
    expect(plan(line, { 2: 'replace' })[0]).toMatchObject({ saves: true, conflicts: [], location: { service_phone: '512-555-0199' } });
    expect(plan(line, { 2: 'skip' })[0].saves).toBe(false);
    expect(plan([HEAD, 'SAMPLE North\t\t\t\t\t\t\t\t512.555.0100'])[0]).toMatchObject({ kind: 'No change', saves: false });
  });

  it('never mixes two addresses', () => {
    const have = [{ ...north, billing_address_same: 'No' as const, billing_address_1: '400 Billing Ln', payto_city: 'Austin' }];
    const [r] = plan(['Clinic\tBilling Address\tBilling City\tPay-to City', 'SAMPLE North\t7 Other Rd\tDallas\tDallas'], {}, have);
    expect(r.saves).toBe(false);
    expect(r.conflicts.map((c) => c.field).sort()).toEqual(['billing_address_1', 'payto_city']);
  });

  it('a separate billing address does not quietly replace "same as service"', () => {
    const [r] = plan(['Clinic\tBilling Address\tBilling City\tBilling State\tBilling ZIP', 'SAMPLE North\t7 Other Rd\tDallas\tTX\t75001'], {}, [north]);
    expect(r).toMatchObject({ kind: 'Update', saves: false });
    const [f] = plan(['Clinic\tBilling Address\tBilling City\tBilling State\tBilling ZIP', 'SAMPLE North\t7 Other Rd\tDallas\tTX\t75001'], { 2: 'replace' }, [north]);
    expect(f.location).toMatchObject({ billing_address_same: 'No', billing_address_1: '7 Other Rd', billing_zip: '75001' });
  });

  it('asks when it is not sure', () => {
    const rows = plan([HEAD,
      'SAMPLE North\t\t\t\t77 New Rd\tWaco\tTX\t76701', // same name, other address
      'Other Name\t\t\t\t9 Lake Avenue\tBoulder\tCO\t80301', // same address, other name
      'Third Site\tSAMPLE Group LLC']); // same group, no address
    expect(rows.map((r) => [r.kind, r.saves, r.target?.location_id])).toEqual([['Check', false, 'n'], ['Check', false, 's'], ['Check', false, 'n']]);
    const [added, filled] = plan([HEAD, 'SAMPLE North\t\t\t\t77 New Rd\tWaco\tTX\t76701', 'Other Name\t\t\t\t9 Lake Avenue\tBoulder\tCO\t80301\t3035550100'], { 2: 'add', 3: 'replace' });
    expect(added).toMatchObject({ saves: true, location: { location_id: '', service_city: 'Waco' } });
    expect(filled).toMatchObject({ saves: true, location: { location_id: 's', service_location_name: 'Other Name' } });
  });

  it('adds another group in the same building, and another suite', () => {
    const [other, suite] = plan([HEAD, 'Else Clinic\tElse PA\t1888777665\t997654321\t1200 Example Pkwy Ste 210\tAustin\tTX\t78758', 'SAMPLE Lab\t\t\t991234567\t1200 Example Pkwy Ste 300\tAustin\tTX\t78758']);
    expect(other).toMatchObject({ kind: 'New', saves: true });
    expect(other.notes.join()).toContain('another group');
    expect(suite.kind).toBe('New');
  });

  it('a row about the group alone needs one location to go to', () => {
    const line = ['Group Name\tTax ID\tCLIA', 'SAMPLE Group LLC\t991234567\t45D0000000'];
    expect(plan(line, {}, [north])[0]).toMatchObject({ kind: 'Update', location: { location_id: 'n', clia_number: '45D0000000' } });
    expect(plan(line)[0]).toMatchObject({ kind: 'Error', saves: false });
    expect(plan(line)[0].notes[0]).toContain('Fits 2 locations');
  });

  it('writes to a place once', () => {
    const rows = plan([`${HEAD}\tFax`, 'SAMPLE North\t\t\t\t\t\t\t\t\t1', 'SAMPLE North\t\t\t\t\t\t\t\t\t2']);
    expect(rows.map((r) => [r.kind, r.saves])).toEqual([['Update', true], ['Same place', false]]);
  });
});

describe('save and undo', () => {
  const owner = { id: 'o', full_name: 'SAMPLE Owner', address: '', ownership_pct: '100', interest_type: 'Owner', relationship: '', ssn_encrypted: { iv: 'a', ct: 'b' }, ssn_last4: '2222' };
  const kept: Location = { ...north, ownership_interests: [owner] };
  beforeEach(async () => { await unlocked(); await db.locations.add(kept); });
  const list = input([`${HEAD}\tFax`, 'SAMPLE North\t\t\t\t\t\t\t\t\t5125550101', 'SAMPLE East\t\t\t\t5 Elm St\tBoston\tMA\t02110']);
  const stamp = () => locationStamp(list, [kept]);
  const undo = async () => revertBatch((await db.audit_log.toArray()).find((e) => e.action_type === 'BULK_LOCATION_IMPORT')!.log_id);

  it('updates one, adds one, and undoes both', async () => {
    const res = await saveLocations(list, 'x.csv', stamp());
    expect(res).toMatchObject({ added: 1, updated: 1 });
    expect(await db.locations.get('n')).toMatchObject({ service_fax: '5125550101', ownership_interests: [owner] });
    expect(await undo()).toMatchObject({ ok: true, undone: 2, kept: 0 });
    expect(await db.locations.toArray()).toEqual([kept]);
  });

  it('undo keeps an added location that has a provider now', async () => {
    const { ids } = await saveLocations(list, 'x.csv', stamp());
    await db.assignments.add(blankAssignment('p1', ids[1]));
    expect(await undo()).toMatchObject({ ok: true, undone: 1, kept: 1 });
    expect(await db.locations.count()).toBe(2);
  });

  it('stops when the data changed after the preview', async () => {
    const old = stamp();
    await db.locations.update('n', { service_fax: '9' });
    await expect(saveLocations(list, 'x.csv', old)).rejects.toThrow(/changed since this preview/);
    expect(await db.locations.count()).toBe(1);
  });
});
