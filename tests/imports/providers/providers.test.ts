import { beforeEach, describe, expect, it } from 'vitest';
import { revertBatch } from '../../../src/credentialing/audit/audit';
import { db } from '../../../src/core/db/db';
import { readPasted } from '../../../src/imports/enrollments/read';
import { blankCaqhProfile, blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { withoutCaqh, type Provider } from '../../../src/core/model/types';
import { PROVIDER_HEADERS, planProviders, splitName, type ProviderInput } from '../../../src/imports/providers/plan';
import { providerStamp, saveProviders } from '../../../src/imports/providers/save';
import { flaggedFields } from '../../../src/screens/provider/missing';
import { unlocked } from '../../unlocked';

const north = { ...blankLocation('n'), service_location_name: 'SAMPLE North', group_name: 'SAMPLE Group' };
const south = { ...blankLocation('s'), service_location_name: 'SAMPLE South', group_name: 'SAMPLE Group' };
const rivera: Provider = { ...blankProvider('p1'), legal_last_name: 'SAMPLE-Rivera', legal_first_name: 'Alicia', individual_npi: '1234567893' };
const input = (lines: string[], decisions = {}): ProviderInput => {
  const read = readPasted(lines.join('\n'));
  if (!read.ok) throw new Error(read.error);
  const rows = read.source.sheets[0].rows;
  const headerRow = PROVIDER_HEADERS.findRow(rows);
  return { rows, headerRow, columns: PROVIDER_HEADERS.suggest(rows[headerRow - 1]), decisions, date1904: false };
};
const plan = (lines: string[], decisions = {}) => planProviders(input(lines, decisions), [rivera], [north, south]);
const HEAD = 'Last Name\tFirst Name\tDegree\tNPI\tDOB\tState of License\tLicense #\tFacility\tEmail\tPer Claim';

describe('splitName', () => {
  it.each([
    ['SAMPLE-Lee, David A, LCSW', { last: 'SAMPLE-Lee', first: 'David', middle: 'A', degree: 'LCSW' }],
    ['David A. SAMPLE-Lee RBT', { last: 'SAMPLE-Lee', first: 'David', middle: 'A.', degree: 'RBT' }],
    ['Lee, David', { last: 'Lee', first: 'David', middle: '', degree: '' }],
    ['David Lee, M.D.', { last: 'Lee', first: 'David', middle: '', degree: 'M.D.' }],
    ['', { last: '', first: '', middle: '', degree: '' }],
  ])('%s', (text, parts) => expect(splitName(text)).toEqual(parts));
});

describe('planProviders', () => {
  it('reads a new provider, marked as having no CAQH profile', () => {
    const [r] = plan([HEAD, 'SAMPLE-Santos\tMaria\tLCSW\t1987654328\t3/4/1985\tTexas\tL-22\tSAMPLE North\tmaria@sample.invalid\t$1,000,000']);
    expect(r).toMatchObject({ kind: 'New', saves: true, notes: [], locations: [north] });
    expect(r.provider).toMatchObject({ legal_last_name: 'SAMPLE-Santos', dob: '1985-03-04', primary_license_state: 'TX', malpractice_per_claim: '1000000', no_caqh: true, caqh_profile: { email: 'maria@sample.invalid' } });
    expect(r.provider!.field_confidence.individual_npi).toBe('parsed');
  });

  it('sorts the rest: known, look-alike, repeated and wrong rows', () => {
    const rows = plan([HEAD,
      'Other\tName\t\t1234567893',
      'SAMPLE-Rivera\tAlicia',
      'SAMPLE-Santos\tMaria\t\t\t\t\t\tSAMPLE North',
      'SAMPLE-Santos\tMaria\t\t\t\t\t\tSAMPLE South',
      'SAMPLE-Bad\tNpi\t\t1234567890',
      'SAMPLE-Bad\tDate\t\t\tsoon',
      '\tNobody']);
    expect(rows.map((r) => r.kind)).toEqual(['Already here', 'Check', 'New', 'Same person', 'Error', 'Error', 'Error']);
    expect(rows[0].notes[0]).toContain('The names differ');
    expect(rows[1].notes[0]).not.toContain('differ');
    expect(rows.filter((r) => r.saves).map((r) => r.row)).toEqual([4]);
    expect(rows[2].locations).toEqual([north, south]);
    expect(plan([HEAD, 'SAMPLE-Rivera\tAlicia'], { 2: 'add' })[0].saves).toBe(true);
  });

  it('keeps two people with one name apart when their NPIs differ', () => {
    expect(plan([HEAD, 'SAMPLE-Rivera\tAlicia\t\t1987654328'])[0].kind).toBe('New');
  });

  it('says which location it could not place, and still adds the provider', () => {
    const [none, two] = plan([HEAD, 'SAMPLE-A\tOne\t\t\t\t\t\tNowhere; SAMPLE South', 'SAMPLE-B\tTwo\t\t\t\t\t\tSAMPLE Group']);
    expect(none).toMatchObject({ saves: true, locations: [south] });
    expect(none.notes.join()).toContain('No location named "Nowhere"');
    expect(two.notes.join()).toContain('fits 2 locations');
  });

  it('a CAQH ID in the list means the provider has a profile', () => {
    const [r] = plan(['Last Name\tFirst Name\tCAQH ID', 'SAMPLE-C\tThree\t12345678']);
    expect(r.provider).toMatchObject({ caqh_id: '12345678' });
    expect(r.provider!.no_caqh).toBeUndefined();
  });

  it('never offers a field for an SSN', () => {
    expect(PROVIDER_HEADERS.suggest(['SSN', 'Social Security Number'])).toEqual({});
  });
});

describe('save and undo', () => {
  beforeEach(async () => { await unlocked(); await db.locations.bulkAdd([north, south]); await db.providers.add(rivera); });
  const list = input([HEAD, 'SAMPLE-A\tOne\t\t\t\t\t\tSAMPLE North; SAMPLE South', 'SAMPLE-B\tTwo']);
  const stamp = () => providerStamp(list, [rivera], [north, south]);
  const undo = async () => revertBatch((await db.audit_log.toArray()).find((e) => e.action_type === 'BULK_PROVIDER_IMPORT')!.log_id);

  it('adds providers with locations, the first one primary, and undoes it all', async () => {
    const { ids, placed } = await saveProviders(list, 'x.csv', stamp());
    expect([ids.length, placed]).toEqual([2, 1]);
    const at = await db.assignments.toArray();
    expect(at.map((a) => [a.location_id, a.is_primary_location]).sort()).toEqual([['n', true], ['s', false]]);
    expect(await undo()).toMatchObject({ ok: true, kept: 0 });
    expect((await db.providers.toArray()).map((p) => p.provider_id)).toEqual(['p1']);
    expect(await db.assignments.count()).toBe(0);
  });

  it('undo keeps a provider who has an enrollment now', async () => {
    const { ids } = await saveProviders(list, 'x.csv', stamp());
    await db.enrollments.add(blankEnrollment(ids[0], 'n', 'cigna'));
    expect(await undo()).toMatchObject({ ok: true, undone: 1, kept: 3 });
    expect((await db.providers.toArray()).map((p) => p.provider_id).sort()).toEqual(['p1', ids[0]].sort());
    expect(await db.assignments.count()).toBe(2);
  });

  it('stops when the data changed after the preview', async () => {
    const old = stamp();
    await db.providers.add({ ...blankProvider('p2'), legal_last_name: 'SAMPLE-B', legal_first_name: 'Two' });
    await expect(saveProviders(list, 'x.csv', old)).rejects.toThrow(/changed since this preview/);
    expect(await db.providers.count()).toBe(2);
  });
});

describe('no CAQH profile', () => {
  it('asks for no CAQH ID until one is on file', () => {
    const p = { ...blankProvider('x'), no_caqh: true };
    expect(flaggedFields(p).has('caqh_id')).toBe(false);
    expect(flaggedFields(blankProvider('x')).has('caqh_id')).toBe(true);
    expect(withoutCaqh({ ...p, caqh_id: '12345678' })).toBe(false);
    expect(blankCaqhProfile().references).toEqual([]);
  });
});
