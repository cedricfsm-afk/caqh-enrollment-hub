import { describe, expect, it } from 'vitest';
import { blankSchedule } from '../../../src/core/model/factories';
import { formatSchedule, to12h } from '../../../src/core/model/schedule';
import { parseHours } from '../../../src/forms/pdf/caqh-sources';

describe('location schedule', () => {
  it('formats open days like CAQH office hours, so the form fillers can split them', () => {
    const s = { ...blankSchedule(), Mon: { open: true, start: '08:00', end: '17:00' }, Sat: { open: true, start: '09:00', end: '13:30' } };
    expect(formatSchedule(s)).toBe('Mon 8:00 AM-5:00 PM; Sat 9:00 AM-1:30 PM');
    expect([...parseHours(formatSchedule(s)).entries()]).toEqual([[0, [480, 1020]], [5, [540, 810]]]);
    expect(formatSchedule(blankSchedule())).toBe('');
    expect(formatSchedule(undefined)).toBe('');
    expect(to12h('00:15')).toBe('12:15 AM');
    expect(to12h('12:00')).toBe('12:00 PM');
  });
});
