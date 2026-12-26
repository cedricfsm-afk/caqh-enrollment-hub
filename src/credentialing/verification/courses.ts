import { cleanState, deaApplies, licensesOf } from '../../core/model/credentials';
import type { Course, Provider } from '../../core/model/types';

export const hoursOf = (c: Pick<Course, 'hours'>): number => { const n = Number(c.hours); return Number.isFinite(n) && n > 0 ? n : 0; };
const sum = (l: Course[]) => Math.round(l.reduce((n, c) => n + hoursOf(c), 0) * 100) / 100;

export interface CourseRow { state: string; hours: string; since: string; done: number; /** Hours still to do; null when no goal is set. */ short: number | null; exp: string }
/** One line per licensed state: what it wants and what is done. */
export function courseRows(p: Provider): CourseRow[] {
  const licenses = licensesOf(p);
  const states = [...new Set([...licenses.map((l) => l.state), ...(p.course_goals ?? []).map((g) => g.state)].filter(Boolean))];
  return states.map((state) => {
    const goal = p.course_goals?.find((g) => g.state === state) ?? { state, hours: '', since: '' };
    const done = sum((p.courses ?? []).filter((c) => (!cleanState(c.state) || cleanState(c.state) === state) && (!goal.since || c.date >= goal.since)));
    const need = hoursOf(goal);
    return { ...goal, done, short: need ? Math.max(0, Math.round((need - done) * 100) / 100) : null, exp: licenses.find((l) => l.state === state)?.exp_date ?? '' };
  });
}

/** Hours DEA registration asks for once, since June 2023 (MATE Act). */
export const DEA_HOURS = 8;
export interface DeaTraining { state: 'none' | 'done' | 'exempt' | 'short'; hours: number }
export function deaTraining(p: Provider): DeaTraining {
  const hours = sum((p.courses ?? []).filter((c) => c.kind === 'DEA training'));
  if (p.dea_training === 'Exempt') return { state: 'exempt', hours };
  if (p.dea_training === 'Done' || hours >= DEA_HOURS) return { state: 'done', hours };
  return { state: deaApplies(p) ? 'short' : 'none', hours };
}
