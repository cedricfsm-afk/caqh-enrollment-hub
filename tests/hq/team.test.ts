import { describe, expect, it } from 'vitest';
import { customerState } from '../../src/hq/customers';
import { lastFile, summarize, teamTasks, type Person } from '../../src/hq/team';
import type { StatusPayload, StatusTask } from '../../src/team/status-file';

const T = '2026-12-23';
const task = (more: Partial<StatusTask>): StatusTask => ({ type: 'Follow up', due: '', when: 'now', who: 'SAMPLE-A', what: 'Aetna', where: '', why: '', waiting: null, ...more });
const person = (as_of: string, tasks: StatusTask[], more: Partial<Person> = {}): Person =>
  ({ id: 'a', name: 'Ana', own: false, status: { v: 1, member_id: 'a', made_at: `${as_of}T12:00:00.000Z`, as_of, providers: 3, with_payer: 2, tasks, missing: [] } satisfies StatusPayload, ...more });

describe('My Team', () => {
  it('counts lateness up to today, not to the day the file was made', () => {
    const p = person('2026-12-18', [
      task({ due: '2026-12-20', when: 'soon', why: 'Follow-up due in 2 days', waiting: 10 }),
      task({ type: 'Expiring credential', due: '2026-12-27', why: 'Expires in 9 days · renewal requested' }),
      task({ due: '2026-12-25', when: 'soon', why: 'Follow-up due in 7 days' }),
    ]);
    const tasks = teamTasks([p], T);
    expect(tasks).toMatchObject([
      { why: 'Follow-up 3 days late', waiting: 15, late: true },
      { why: 'Expires in 4 days · renewal requested', late: false },
    ]);
    expect(summarize(p, tasks, T)).toEqual({ now: 2, late: 1, expiring: 1 });
  });

  it('puts exclusion matches first, then the latest work', () => {
    const p = person(T, [task({ what: 'now' }), task({ what: 'late', due: '2026-12-01' }), task({ what: 'OIG', type: 'Exclusion match' })]);
    expect(teamTasks([p], T).map((t) => t.what)).toEqual(['OIG', 'late', 'now']);
  });

  it('says how old each file is', () => {
    const text = (d: string) => lastFile(person(d, []), T).text;
    expect([text(T), text('2026-12-24'), text('2026-12-22'), text('2026-12-16'), text('2026-12-15')]).toEqual(['Today', 'Today', 'Yesterday', '7 days ago', '8 days ago, ask for a new one']);
    expect(lastFile(person(T, [], { status: null }), T).text).toBe('No file yet');
    expect(lastFile(person(T, [], { own: true }), T).text).toBe('Live from this browser');
  });
});

describe('customerState', () => {
  it('speaks up 30 days before a renewal, for active customers only', () => {
    const s = (status: 'Active' | 'Ended' | 'Trying it', renews_on: string) => customerState({ status, renews_on }, T);
    expect(s('Active', '2027-02-10')).toMatchObject({ text: 'Active', due: false });
    expect(s('Active', '')).toMatchObject({ text: 'Active' });
    expect(s('Active', '2027-01-22')).toMatchObject({ text: 'Renews in 30 days', due: true });
    expect(s('Active', '2026-12-24')).toMatchObject({ text: 'Renews in 1 day' });
    expect(s('Active', T)).toMatchObject({ text: 'Renews today' });
    expect(s('Active', '2026-12-20')).toMatchObject({ text: 'Renewal 3 days late', tone: 'bad' });
    expect(s('Ended', '2026-12-20')).toMatchObject({ text: 'Ended', due: false });
  });
});
