import { describe, expect, it } from 'vitest';
import { blankAssignment, blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Enrollment, Payer } from '../../../src/core/model/types';
import { todayTasks } from '../../../src/credentialing/tasks/items';

const T = '2026-12-23';
const payers = ['aetna', 'cigna', 'medicare', 'uhc', 'bcbs'].map((id, i) => ({ payer_id: id, name: id, category: 'Commercial', sort_order: i }) as Payer);
const p = { ...blankProvider('p'), legal_last_name: 'SAMPLE-A', legal_first_name: 'B' };
const l = { ...blankLocation('l'), service_location_name: 'SAMPLE Clinic' };
const en = (payer: string, more: Partial<Enrollment>) => ({ ...blankEnrollment('p', 'l', payer), ...more });
const run = (enrollments: Enrollment[], provider = p) => todayTasks({ providers: [provider], locations: [l], enrollments, payers, renewals: {}, expirations: [] }, T);

describe('todayTasks', () => {
  it('lists late follow-ups, denials, packets and renewals, once each', () => {
    const tasks = run([
      en('aetna', { status: 'In Review', date_submitted: '2026-11-01', next_follow_up: '2026-12-20' }),
      en('cigna', { status: 'Denied' }),
      en('uhc', { status: 'Draft', packet_ready: true }),
      en('bcbs', { status: 'Approved', effective_date_actual: '2024-01-15' }),
    ]);
    expect(tasks.map((t) => [t.payer_id, t.type])).toEqual(expect.arrayContaining([['aetna', 'Follow up'], ['cigna', 'Fix denial'], ['uhc', 'Send packet'], ['bcbs', 'Payer renewal']]));
    expect(tasks).toHaveLength(4);
    expect(tasks.find((t) => t.payer_id === 'aetna')).toMatchObject({ when: 'now', waiting: 52 });
  });

  it('chases a request nobody set a date for, and leaves later ones out', () => {
    expect(run([en('aetna', { status: 'Submitted', date_submitted: '2026-11-01' })])).toMatchObject([{ type: 'Follow up', when: 'now' }]);
    expect(run([en('aetna', { status: 'Submitted', date_submitted: '2026-12-20', next_follow_up: '2026-12-28' })])).toMatchObject([{ when: 'soon' }]);
    expect(run([en('aetna', { status: 'Submitted', date_submitted: '2026-12-20', next_follow_up: '2027-02-01' })])).toEqual([]);
  });

  it('puts an undecided exclusion match first', () => {
    const hit = { ...p, exclusion_checks: [{ id: 'c', checked_on: T, list: 'OIG LEIE', file_name: 'f.csv', result: 'Review' as const, matches: [{ name: 'X', npi: '', dob: '', state: '', type: '', date: '', who: '', why: '' }] }] };
    expect(run([en('aetna', { status: 'Submitted', date_submitted: '2026-11-01' })], hit)[0]).toMatchObject({ type: 'Exclusion match', provider_id: 'p' });
  });

  it('warns about payers that will not be ready on the first day', () => {
    const go = (first_day: string, more: Partial<Enrollment>) => todayTasks({
      providers: [p], locations: [l], payers, renewals: {}, expirations: [], assignments: [{ ...blankAssignment('p', 'l'), first_day }],
      enrollments: [en('aetna', { status: 'Submitted', date_submitted: '2026-12-20', next_follow_up: '2027-03-01', ...more })],
    }, T);
    expect(go('2027-01-15', {})).toMatchObject([{ type: 'Start date', due: '2027-01-15', what: 'aetna' }]);
    const ok = { status: 'Approved', next_follow_up: '', effective_date_actual: '2026-12-22' } as const;
    expect(go('2027-01-15', ok)).toEqual([]);
    expect(go('2027-01-15', { ...ok, effective_date_actual: '2027-02-01' })).toMatchObject([{ type: 'Start date' }]);
    expect(go('2027-12-15', {})).toEqual([]);
    expect(go('2026-10-01', {})).toEqual([]);
  });

  it('lists the user\u2019s own tasks up to a week ahead', () => {
    const own = [{ id: '1', text: 'Now', due: '' }, { id: '2', text: 'Soon', due: '2026-12-28', provider_id: 'p' }, { id: '3', text: 'Later', due: '2027-02-01' }];
    expect(todayTasks({ providers: [p], locations: [l], enrollments: [], payers, renewals: {}, expirations: [], own }, T).map((t) => [t.what, t.when, t.who])).toEqual([['Now', 'now', ''], ['Soon', 'soon', 'SAMPLE-A, B']]);
  });

  it('lists a change until everyone is told', () => {
    const n = (id: string, told_on = '') => ({ id, name: id, due: '2026-12-30', told_on, reference: '' });
    const at = (...notices: ReturnType<typeof n>[]) => todayTasks({ providers: [], locations: [{ ...l, changes: [{ id: 'c', kind: 'address', what: '', happened_on: T, notices }] }], enrollments: [], payers, renewals: {}, expirations: [] }, T);
    expect(at(n('aetna'), n('uhc'), n('bcbs', T))).toMatchObject([{ type: 'Report change', what: '2 to tell', due: '2026-12-30', payer_id: null }]);
    expect(at(n('aetna', T))).toEqual([]);
  });
});
