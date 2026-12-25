import { daysUntil } from '../credentialing/readiness/engine';
import { CREDENTIAL_LEAD_DAYS, dueWords, expiryWords } from '../credentialing/tasks/items';
import type { StatusPayload, StatusTask } from '../team/status-file';
import type { Tone } from './customers';

export interface Person { id: string; name: string; status: StatusPayload | null; own: boolean }
export interface TeamTask extends StatusTask { key: string; person_id: string; person: string; late: boolean }

/** A file older than this many days is flagged. */
export const STALE_DAYS = 7;
/** Whole days since the file was made. A sender's clock or time zone ahead of ours counts as today. */
const age = (s: StatusPayload, today: string) => Math.max(0, -daysUntil(s.as_of, today));

/** Brings a task's day counts from the day the file was made up to today. */
export function freshen(t: StatusTask, s: StatusPayload, today: string): StatusTask {
  const older = age(s, today);
  if (!older) return t;
  let why = t.why;
  if (t.due) for (const words of [dueWords, expiryWords]) why = why.replace(words(daysUntil(t.due, s.as_of)), words(daysUntil(t.due, today)));
  return { ...t, why, when: t.due && t.due > today && t.when === 'soon' ? 'soon' : 'now', waiting: t.waiting === null ? null : t.waiting + older };
}

/** What each person has to do now, most pressing first. */
export function teamTasks(people: Person[], today: string): TeamTask[] {
  const first = (t: TeamTask) => (t.type === 'Exclusion match' ? 0 : 1);
  return people.flatMap((p) => (p.status?.tasks ?? []).map((raw, i) => {
    const t = freshen(raw, p.status!, today);
    return { ...t, key: `${p.id}|${i}`, person_id: p.id, person: p.name, late: !!t.due && t.due < today };
  })).filter((t) => t.when === 'now')
    .sort((a, b) => first(a) - first(b) || (a.due || today).localeCompare(b.due || today) || a.person.localeCompare(b.person) || a.who.localeCompare(b.who));
}

export function summarize(p: Person, tasks: TeamTask[], today: string) {
  const mine = tasks.filter((t) => t.person_id === p.id);
  return {
    now: mine.length,
    late: mine.filter((t) => t.late).length,
    expiring: mine.filter((t) => t.type === 'Expiring credential' && !t.late && daysUntil(t.due, today) <= CREDENTIAL_LEAD_DAYS).length,
  };
}

export function lastFile(p: Person, today: string): { text: string; tone: Tone } {
  if (p.own && p.status) {
    // The app saves it again at each unlock and each change, so an older one means the app was not opened since.
    const d = age(p.status, today);
    return d === 0 ? { text: 'Live from this browser', tone: 'ok' } : { text: `${d === 1 ? 'Yesterday' : `${d} days ago`}, open the app to update`, tone: d > STALE_DAYS ? 'soon' : 'ok' };
  }
  if (!p.status) return { text: 'No file yet', tone: 'muted' };
  const d = age(p.status, today);
  if (d > STALE_DAYS) return { text: `${d} days ago, ask for a new one`, tone: 'soon' };
  return { text: d === 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`, tone: 'ok' };
}
