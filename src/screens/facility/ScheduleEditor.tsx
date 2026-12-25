import { blankSchedule } from '../../core/model/factories';
import { WEEK_DAYS, type DayHours, type WeekDay, type WeekSchedule } from '../../core/model/types';

/** Location schedule: one row per day with Open, start and end (24-hour time inputs). */
export function ScheduleEditor({ value, onChange }: { value: WeekSchedule | undefined; onChange: (s: WeekSchedule) => void }) {
  const s = value ?? blankSchedule();
  const set = (d: WeekDay, patch: Partial<DayHours>) => onChange({ ...s, [d]: { ...s[d], ...patch } });
  return (
    <fieldset className="schedule" aria-label="Location schedule">
      <legend data-jump="Schedule">Location schedule</legend>
      <table>
        <thead><tr><th>Day</th><th>Open</th><th>Start</th><th>End</th></tr></thead>
        <tbody>
          {WEEK_DAYS.map((d) => (
            <tr key={d}>
              <th scope="row">{d}</th>
              <td><input type="checkbox" aria-label={`${d} open`} checked={!!s[d]?.open}
                onChange={(e) => set(d, e.target.checked
                  ? { open: true, start: s[d]?.start || '08:00', end: s[d]?.end || '17:00' }
                  : { open: false })} /></td>
              <td><input type="time" aria-label={`${d} start`} value={s[d]?.start ?? ''} disabled={!s[d]?.open} onChange={(e) => set(d, { start: e.target.value })} /></td>
              <td><input type="time" aria-label={`${d} end`} value={s[d]?.end ?? ''} disabled={!s[d]?.open} onChange={(e) => set(d, { end: e.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </fieldset>
  );
}
