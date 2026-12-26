import { describe, expect, it } from 'vitest';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import { fieldApplies, PROVIDER_CARDS } from '../../../src/core/model/fields';
import type { Enrollment, Payer, Provider } from '../../../src/core/model/types';
import { startRound } from '../../../src/credentialing/enrollments/lifecycle';
import { collectExpirations, sourceOf } from '../../../src/credentialing/expirations/items';
import { mergedProvider } from '../../../src/credentialing/readiness/merge';
import { todayTasks } from '../../../src/credentialing/tasks/items';
import { courseRows, deaTraining } from '../../../src/credentialing/verification/courses';
import { checkState, licenseCheckRows, verifyItems } from '../../../src/credentialing/verification/items';

const T = '2026-12-26';
const p: Provider = { ...blankProvider('p'), legal_last_name: 'SAMPLE-A', legal_first_name: 'B', primary_license_state: 'TX', primary_license_number: 'S1', primary_license_exp: '2027-06-01' };
const check = (verified_on: string) => ({ id: 'v', item: 'license|TX|S1', label: '', source: '', verified_on, result: 'Verified' as const, by: '', note: '' });
const course = (hours: string, more = {}) => ({ id: hours, title: 'SAMPLE', kind: 'CME / CE', date: '2026-05-01', hours, state: '', ...more });

describe('verification', () => {
  it('asks for claims history and board actions, and takes the user\u2019s own limit', () => {
    expect(verifyItems(p).map((i) => i.id)).toEqual(expect.arrayContaining(['claims', 'actions']));
    expect(checkState(check('2026-09-10'), T).state).toBe('fresh');
    expect(checkState(check('2026-09-10'), T, 90).state).toBe('old');
  });
  it('wants each license looked up once a month', () => {
    expect(licenseCheckRows([p], T)).toMatchObject([{ due: true, last: '' }]);
    expect(licenseCheckRows([{ ...p, verifications: [check('2026-12-01')] }], T)).toMatchObject([{ due: false }]);
    expect(licenseCheckRows([{ ...p, verifications: [check('2026-11-01')] }], T)).toMatchObject([{ due: true }]);
    expect(licenseCheckRows([{ ...p, status: 'Terminated' }], T)).toEqual([]);
  });
});

describe('courses', () => {
  it('counts hours per license from the day set', () => {
    const q = { ...p, course_goals: [{ state: 'TX', hours: '24', since: '2026-01-01' }], courses: [course('10'), course('5.5', { state: 'TX' }), course('3', { state: 'FL' }), course('9', { date: '2025-12-31' })] };
    expect(courseRows(q)).toEqual([{ state: 'TX', hours: '24', since: '2026-01-01', done: 15.5, short: 8.5, exp: '2027-06-01' }]);
    expect(courseRows(p)[0].short).toBeNull();
  });
  it('works out the DEA training', () => {
    expect(deaTraining(p).state).toBe('none');
    const d = { ...p, dea_number: 'FA1' };
    expect(deaTraining(d).state).toBe('short');
    expect(deaTraining({ ...d, courses: [course('8', { kind: 'DEA training' })] }).state).toBe('done');
    expect(deaTraining({ ...d, dea_training: 'Exempt' }).state).toBe('exempt');
  });
});

it('puts a reappointment and the group\u2019s Medicaid renewal in Expirations', () => {
  const h = { id: 'h', hospital_name: 'SAMPLE General', hospital_npi: '', hospital_ein: '', hospital_address: '', status: 'Active' as const, reappointment_date: '2027-03-01' };
  const items = collectExpirations([{ ...p, primary_license_exp: '', hospital_privileges: [h, { ...h, id: 'x', status: 'Ended' }] }], [{ ...blankLocation('l'), medicaid_renewal_due: '2027-04-01' }], [], T);
  expect(items.map((i) => [i.type, i.due])).toEqual([['Hospital Privileges', '2027-03-01'], ['Payer Renewal', '2027-04-01']]);
  expect(items.map(sourceOf)).toEqual([{ kind: 'privilege', id: 'h' }, { kind: 'location_field', field: 'medicaid_renewal_due' }]);
  expect(todayTasks({ providers: [p], locations: [], enrollments: [], payers: [], renewals: {}, expirations: items }, T)).toMatchObject([{ what: 'Hospital Privileges', why: 'Renewal due in 65 days' }]);
});

it('puts an appeal deadline on Today until it is sent, and files it with the round', () => {
  const e: Enrollment = { ...blankEnrollment('p', 'l', 'aetna'), status: 'Denied', appeal_by: '2027-01-10', fee: '$750', next_follow_up: '2027-02-01' };
  const run = (x: Enrollment) => todayTasks({ providers: [p], locations: [blankLocation('l')], enrollments: [x], payers: [{ payer_id: 'aetna', name: 'Aetna' } as Payer], renewals: {}, expirations: [] }, T);
  expect(run(e)).toMatchObject([{ type: 'Fix denial', due: '2027-01-10', why: 'Denied. Appeal due in 15 days' }]);
  expect(run({ ...e, appeal_sent: T })).toEqual([]);
  const next = startRound(e, 'Initial', T);
  expect(next).toMatchObject({ appeal_by: '', fee: '' });
  expect(next.history![0]).toMatchObject({ appeal_by: '2027-01-10', fee: '$750' });
});

it('asks for a supervising physician only when the degree needs one', () => {
  const def = PROVIDER_CARDS.flatMap((c) => c.fields).find((f) => f.field === 'supervising_name')!;
  const shown = (degree: string, more = {}) => fieldApplies(def, { ...p, degree, ...more }, new Set());
  expect([shown('NP'), shown('PA-C'), shown('MD'), shown('D.O.'), shown(''), shown('MD', { supervising_name: 'X' })]).toEqual([true, true, false, false, false, true]);
});

it('keeps both records\u2019 lists when two are merged', () => {
  const out = mergedProvider({ ...p, courses: [course('1')] }, { ...p, courses: [course('2')], claims: [{ id: 'c', incident_date: '', filed_date: '', status: 'Open', amount: '', carrier: '', description: '' }] }, {});
  expect(out.courses).toHaveLength(2);
  expect(out.claims).toHaveLength(1);
});
