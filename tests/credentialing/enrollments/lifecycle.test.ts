import { describe, expect, it } from 'vitest';
import { addMonths, daysWaiting, inNetworkSince, recredDue, startRound, withFollowUp, withStatus } from '../../../src/credentialing/enrollments/lifecycle';
import { blankEnrollment } from '../../../src/core/model/factories';
import type { Payer } from '../../../src/core/model/types';

const T = '2026-12-23';
const payer = (id: string, more: Partial<Payer> = {}) => ({ payer_id: id, name: id, category: 'Commercial', sort_order: 1, ...more }) as Payer;
const e = blankEnrollment('p', 'l', 'aetna');

describe('enrollment lifecycle', () => {
  it('adds months without spilling into the next one', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2024-02-29', 36)).toBe('2027-02-28');
  });

  it('sending it sets the dates; approval stops the chase', () => {
    const sent = withStatus(e, 'Submitted', payer('aetna', { follow_up_days: 10 }), T);
    expect(sent).toMatchObject({ date_submitted: T, next_follow_up: '2027-01-02' });
    expect(daysWaiting(sent, '2027-01-02')).toBe(10);
    expect(withStatus(sent, 'Approved', undefined, T).next_follow_up).toBe('');
  });

  it('estimates the renewal per payer and lets the real date win', () => {
    const ok = { ...e, status: 'Approved' as const, effective_date_actual: '2024-06-15' };
    expect(recredDue(ok, payer('aetna'))).toEqual({ date: '2027-06-15', estimated: true });
    expect(recredDue(ok, payer('medicare'))).toEqual({ date: '2029-06-15', estimated: true });
    expect(recredDue({ ...ok, recred_due: '2027-03-31' }, payer('aetna'))).toEqual({ date: '2027-03-31', estimated: false });
    expect(recredDue(e, payer('aetna'))).toBeNull();
  });

  it('keeps past requests, and stays in network while renewing', () => {
    const ok = { ...e, status: 'Approved' as const, effective_date_actual: '2024-06-15', tracking_ref_no: 'R1' };
    const next = startRound(ok, 'Recredential', T);
    expect(next).toMatchObject({ status: 'Draft', enrollment_action: 'Recredential', tracking_ref_no: '' });
    expect(next.history).toMatchObject([{ status: 'Approved', tracking_ref_no: 'R1', closed_on: T }]);
    expect(inNetworkSince(next)).toBe('2024-06-15');
    expect(recredDue(next, payer('aetna'))?.date).toBe('2027-06-15');
    expect(inNetworkSince({ ...startRound(ok, 'Termination', T), status: 'Approved' })).toBeNull();
  });

  it('keeps notes newest first', () => {
    const n = (date: string) => ({ date, method: 'Phone' as const, contact: '', reference: '', note: date });
    const two = withFollowUp(withFollowUp(e, n('2026-12-20'), ''), n('2026-12-10'), '2027-01-01');
    expect(two.follow_ups!.map((x) => x.date)).toEqual(['2026-12-20', '2026-12-10']);
    expect(two.next_follow_up).toBe('2027-01-01');
  });
});
