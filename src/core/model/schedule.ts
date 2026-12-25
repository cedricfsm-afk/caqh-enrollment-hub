import { WEEK_DAYS, type WeekSchedule } from './types';

/** "13:30" → "1:30 PM". Other text is returned unchanged. */
export function to12h(t: string): string {
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return t;
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * Open days as "Mon 8:00 AM-5:00 PM; Tue …" (closed days left out), the same shape CAQH office hours use,
 * so the form fillers can split it into morning / afternoon / evening boxes.
 */
export function formatSchedule(s: WeekSchedule | undefined): string {
  if (!s) return '';
  return WEEK_DAYS.filter((d) => s[d]?.open && s[d].start && s[d].end)
    .map((d) => `${d} ${to12h(s[d].start)}-${to12h(s[d].end)}`).join('; ');
}
