// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { isApproved, isOpen, inNetworkSince, startRound, withStatus } from '../../../src/credentialing/enrollments/lifecycle';
import { blankEnrollment, blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Enrollment, Payer } from '../../../src/core/model/types';
import { billCell } from '../../../src/screens/payers/billing';
import { directoryDays, directoryRows, markChecked } from '../../../src/screens/payers/directory';
import { payerSpeed } from '../../../src/screens/payers/speed';
import { unlocked } from '../../unlocked';

const T = '2026-12-24';
const e = (over: Partial<Enrollment> = {}): Enrollment => ({ ...blankEnrollment('p', 'l', 'aetna'), ...over });
const payer = (over: Partial<Payer> = {}): Payer => ({ payer_id: 'aetna', name: 'SAMPLE Aetna', category: 'Commercial', preset: 'commercial', is_custom: false, sort_order: 1, ...over });

describe('enrollment steps', () => {
  it('treats Loaded as approved, and the two new waiting steps as open', () => {
    expect(isApproved(e({ status: 'Loaded' }))).toBe(true);
    expect(inNetworkSince(e({ status: 'Loaded', effective_date_actual: '2026-01-01' }))).toBe('2026-01-01');
    expect([isOpen(e({ status: 'Info Needed' })), isOpen(e({ status: 'Contract Sent' })), isOpen(e({ status: 'Loaded' }))]).toEqual([true, true, false]);
  });

  it('notes the day of approval once, and forgets it when the approval is undone', () => {
    const ok = withStatus(e({ status: 'In Review' }), 'Approved', payer(), T);
    expect(ok).toMatchObject({ approved_on: T, next_follow_up: '' });
    expect(withStatus(ok, 'Loaded', payer(), '2027-01-10').approved_on).toBe(T);
    expect(withStatus(ok, 'In Review', payer(), T).approved_on).toBe('');
    const next = startRound(ok, 'Recredential', T);
    expect([next.approved_on, next.history![0].approved_on]).toEqual(['', T]);
  });

  it('puts a request for information on today’s list', () => {
    expect(withStatus(e({ status: 'In Review', next_follow_up: '2027-02-01' }), 'Info Needed', payer(), T).next_follow_up).toBe(T);
  });
});

describe('who can bill', () => {
  const approved = { status: 'Approved' as const, effective_date_actual: '2026-06-01' };
  it.each<[string, Enrollment | undefined, string]>([
    ['not enrolled', undefined, 'none'],
    ['draft', e(), 'draft'],
    ['contract out', e({ status: 'Contract Sent' }), 'pending'],
    ['in network', e(approved), 'yes'],
    ['starts later', e({ ...approved, effective_date_actual: '2027-02-01' }), 'later'],
    ['no start date', e({ status: 'Approved' }), 'check'],
    ['denied', e({ status: 'Denied' }), 'no'],
    ['renewing keeps billing', startRound(e(approved), 'Recredential', T), 'yes'],
    ['renewal denied', { ...startRound(e(approved), 'Recredential', T), status: 'Denied' }, 'check'],
    ['ended', { ...startRound(e(approved), 'Termination', T), ...approved, effective_date_actual: '2026-12-01' }, 'no'],
    ['ending, with only its start date', e({ ...approved, enrollment_action: 'Termination' }), 'check'],
    ['ends later', { ...startRound(e(approved), 'Termination', T), ...approved, effective_date_actual: '2027-01-31' }, 'yes'],
  ])('%s', (_, x, state) => expect(billCell(x, T).state).toBe(state));

  it('answers for another day', () => expect(billCell(e(approved), '2026-05-31').state).toBe('later'));
});

describe('payer speed', () => {
  it('takes the middle of the real dates, past requests included', () => {
    const list = [
      e({ status: 'Approved', date_submitted: '2026-01-01', approved_on: '2026-01-31', effective_date_actual: '2026-03-01' }),
      e({ provider_id: 'q', status: 'Loaded', date_submitted: '2026-01-01', effective_date_actual: '2026-02-20' }),
      e({ provider_id: 'r', status: 'Submitted', date_submitted: '2026-12-04', history: [{ ...startRound(e({ status: 'Approved', date_submitted: '2025-01-01', approved_on: '2025-04-11' }), 'Initial', T).history![0] }] }),
      e({ provider_id: 's', status: 'Approved', date_submitted: '2026-05-01', effective_date_actual: '2026-04-01' }), // backdated: says nothing
      e({ provider_id: 't', status: 'Approved', enrollment_action: 'Termination', date_submitted: '2026-05-01', approved_on: '2026-05-02' }),
    ];
    expect(payerSpeed(list, [payer(), payer({ payer_id: 'x' })], T)).toEqual([expect.objectContaining({ finished: 3, typical: 50, fastest: 30, slowest: 100, guessed: 1, waiting: 1, longest: 20 })]);
  });
});

describe('directory checks', () => {
  beforeEach(unlocked);
  it('starts off for Medicare and state Medicaid, unless turned on', () => {
    expect([directoryDays(payer()), directoryDays(payer({ payer_id: 'medicare' })), directoryDays(payer({ payer_id: 'medicare', directory_days: 30 })), directoryDays(payer({ recred_months: 60 }))]).toEqual([90, 0, 30, 90]);
  });
  it('lists each payer and address once, and comes back after 90 days', async () => {
    const providers = [{ ...blankProvider('p'), legal_last_name: 'SAMPLE-One' }, { ...blankProvider('q'), legal_last_name: 'SAMPLE-Two' }, { ...blankProvider('r'), status: 'Terminated' as const }];
    await db.locations.add(blankLocation('l'));
    const live = { status: 'Approved' as const, effective_date_actual: '2026-06-01' };
    const enrollments = [e(live), e({ provider_id: 'q', ...live }), e({ provider_id: 'r', ...live }), e({ provider_id: 'q', payer_id: 'x', status: 'Submitted' })];
    const rows = async (day: string) => directoryRows({ providers, locations: await db.locations.toArray(), enrollments, payers: [payer(), payer({ payer_id: 'x' })] }, day);
    const first = await rows(T);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ isDue: true, last: '' });
    expect(first[0].providers).toHaveLength(2);
    await markChecked(first, T);
    expect((await rows(T))[0]).toMatchObject({ isDue: false, last: T, due: '2027-03-24' });
    expect((await rows('2027-03-24'))[0].isDue).toBe(true);
  });
});
