// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { readCsvRows, splitLine } from '../../src/checks/csv-stream';
import { MIN_OIG_ROWS, OIG, checkState, decideMatch, openMatches, runExclusionCheck } from '../../src/checks/exclusions';
import { planRevalidation, saveRevalidation } from '../../src/checks/revalidation';
import { db } from '../../src/db/db';
import { blankEnrollment, blankLocation, blankProvider } from '../../src/model/factories';

const HEAD = 'LASTNAME,FIRSTNAME,MIDNAME,BUSNAME,GENERAL,SPECIALTY,UPIN,NPI,DOB,ADDRESS,CITY,STATE,ZIP,EXCLTYPE,EXCLDATE,REINDATE,WAIVERDATE,WVRSTATE';
const row = (o: Partial<Record<'last' | 'first' | 'bus' | 'npi' | 'dob' | 'rein', string>>) =>
  `"${o.last ?? ''}","${o.first ?? ''}","","${o.bus ?? ''}","X","Y","",${o.npi ?? '0000000000'},${o.dob ?? ''},"1 A ST, STE 2","CITY","TX",00000,"1128a1",20200101,${o.rein ?? '00000000'},00000000,""`;
const filler = Array.from({ length: MIN_OIG_ROWS }, (_, i) => row({ last: `FILLER${i}`, first: 'ZED', dob: '19500101' }));
const oig = (...rows: string[]) => new File([[HEAD, ...filler, ...rows].join('\r\n')], 'UPDATED.csv');
const person = (id: string, last: string, first: string, dob = '1980-02-03', npi = '') => ({ ...blankProvider(id), legal_last_name: last, legal_first_name: first, dob, individual_npi: npi });

beforeEach(async () => { await Promise.all([db.providers.clear(), db.locations.clear(), db.enrollments.clear(), db.audit_log.clear(), db.meta.clear()]); });

describe('csv reader', () => {
  it('reads quoted commas, quotes and line breaks across chunks', async () => {
    expect(splitLine('a,"b, c","d ""e"""')).toEqual(['a', 'b, c', 'd "e"']);
    const got: string[][] = [];
    await readCsvRows(new Blob(['\ufeffx,y\r\n1,"two\nlines"\r\n', '3,4']), (c) => got.push(c));
    expect(got).toEqual([['x', 'y'], ['1', 'two\nlines'], ['3', '4']]);
  });
});

describe('exclusion check', () => {
  it('matches by NPI, name with birth date, and business name; ignores other people and reinstated ones', async () => {
    await db.providers.bulkPut([
      person('npi', 'SAMPLE-ONE', 'Ann', '1980-02-03', '1234567893'), person('name', 'Garcia-Lopez', 'Eva'), person('other', 'Smith', 'John'),
      person('back', 'Jones', 'Kim'), person('nodob', 'Brown', 'Lee', ''), { ...person('gone', 'Garcia-Lopez', 'Eva'), status: 'Terminated' as const },
    ]);
    await db.locations.put({ ...blankLocation('l'), group_name: 'Sample Care, LLC', service_location_name: 'SAMPLE' });
    const r = await runExclusionCheck(oig(
      row({ last: 'MAIDEN', first: 'ANN', npi: '1234567893' }), row({ last: 'GARCIA', first: 'EVA', dob: '19800203' }), row({ last: 'SMITH', first: 'JOHN', dob: '19710101' }),
      row({ last: 'JONES', first: 'KIM', dob: '19800203', rein: '20230101' }), row({ last: 'BROWN', first: 'LEE', dob: '19600101' }), row({ bus: 'SAMPLE CARE INC' }),
    ));
    expect(r).toMatchObject({ list: OIG, providers: 5, groups: 1, review: 4 });
    const open = openMatches(await db.providers.toArray(), await db.locations.toArray());
    expect(open.map((m) => m.id).sort()).toEqual(['l', 'name', 'nodob', 'npi']);
    expect((await db.providers.get('other'))!.exclusion_checks).toMatchObject([{ result: 'Clear' }]);
    expect((await db.providers.get('gone'))!.exclusion_checks).toBeUndefined();
    expect(checkState(await db.providers.toArray(), OIG).due).toBe(false);
  });

  it('does not ask again about someone already ruled out, and marks a confirmed one', async () => {
    await db.providers.put(person('a', 'Garcia', 'Eva', ''));
    await runExclusionCheck(oig(row({ last: 'GARCIA', first: 'EVA', dob: '19500101' })));
    await decideMatch(openMatches(await db.providers.toArray(), [])[0], 'Not the same person');
    expect((await runExclusionCheck(oig(row({ last: 'GARCIA', first: 'EVA', dob: '19500101' })))).review).toBe(0);
    await runExclusionCheck(oig(row({ last: 'GARCIA', first: 'EVA', dob: '19500101' }), row({ last: 'GARCIA', first: 'EVA', dob: '19610101' })));
    await decideMatch(openMatches(await db.providers.toArray(), [])[0], 'Excluded');
    expect((await db.providers.get('a'))!.oig_sam_cleared).toBe('No');
  });

  it('refuses a supplement, a wrong file and an empty one instead of saying clear', async () => {
    await db.providers.put(person('a', 'Garcia', 'Eva'));
    await expect(runExclusionCheck(new File([`${HEAD}\n${row({ last: 'A', first: 'B' })}`], '2611excl.csv'))).rejects.toThrow('not the full OIG list');
    await expect(runExclusionCheck(new File(['color,size\nred,1'], 'x.csv'))).rejects.toThrow('no name or NPI columns');
    await expect(runExclusionCheck(new File([''], 'x.csv'))).rejects.toThrow('empty');
    expect((await db.providers.get('a'))!.exclusion_checks).toBeUndefined();
  });
});

describe('Medicare due dates', () => {
  it('finds dates by NPI and state, prefers the adjusted one, and skips TBD', async () => {
    const providers = [person('p', 'SAMPLE-A', 'B', '', '1234567893'), person('q', 'SAMPLE-C', 'D', '', '1111111112')];
    const locations = [{ ...blankLocation('tx'), service_state: 'TX', group_npi: '1999999992' }, { ...blankLocation('fl'), service_state: 'FL' }];
    const enrollments = [blankEnrollment('p', 'tx', 'medicare'), blankEnrollment('p', 'fl', 'medicare'), blankEnrollment('p', 'tx', 'aetna'), blankEnrollment('q', 'tx', 'medicare')];
    await db.providers.bulkPut(providers); await db.locations.bulkPut(locations); await db.enrollments.bulkPut(enrollments);
    const file = new File([[
      'Enrollment ID,National Provider Identifier,First Name,Last Name,Organization Name,Enrollment State Code,Enrollment Type,Provider Type Text,Enrollment Specialty,Revalidation Due Date,Adjusted Due Date,Individual Total Reassign To,Receiving Benefits Reassignment',
      'I1,1234567893,B,A,,TX,3,x,y,2027-03-31,2027-05-31,1,0', 'I2,1234567893,B,A,,GA,3,x,y,2027-01-31,,1,0', 'I3,1999999992,,,G,TX,1,x,y,04/30/2027,,0,1', 'I4,1111111112,D,C,,TX,3,x,y,TBD,,0,0',
    ].join('\n')], 'revalidation_base.csv');
    const plan = await planRevalidation(file, { providers, locations, enrollments }, undefined, '2026-12-23');
    expect(plan).toMatchObject({ rows: 4, matched: 3, tbd: 1 });
    expect(plan.changes.map((c) => [c.kind, c.state, c.after])).toEqual([['provider', 'TX', '2027-05-31'], ['group', 'TX', '2027-04-30']]);
    await saveRevalidation(plan.changes, file.name);
    expect((await db.enrollments.get(['p', 'tx', 'medicare']))!.recred_due).toBe('2027-05-31');
    expect((await db.locations.get('tx'))!.medicare_revalidation_due).toBe('2027-04-30');
  });
});
