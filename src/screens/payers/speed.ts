import { daysWaiting, isApproved } from '../../credentialing/enrollments/lifecycle';
import type { Enrollment, Payer } from '../../core/model/types';
import { daysUntil } from '../../credentialing/readiness/engine';

export interface PayerSpeed {
  payer: Payer;
  /** Requests with both dates. */
  finished: number;
  /** Middle value, so one very slow request does not skew it. */
  typical: number | null;
  fastest: number | null;
  slowest: number | null;
  /** Finished requests with no approval date: counted to the effective date instead. */
  guessed: number;
  waiting: number;
  longest: number | null;
}

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const middle = (sorted: number[]): number => (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : Math.round((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2));

/** How long each payer took to say yes, from the dates on file, past requests included. Slowest first. */
export function payerSpeed(enrollments: Enrollment[], payers: Payer[], today: string): PayerSpeed[] {
  const out = payers.map((payer): PayerSpeed | null => {
    const mine = enrollments.filter((e) => e.payer_id === payer.payer_id);
    let guessed = 0;
    const days = mine.flatMap((e) => [e, ...(e.history ?? [])]).flatMap((r) => {
      // Leaving a payer or fixing an address says nothing about how long joining takes.
      if (!isApproved(r) || r.enrollment_action === 'Termination' || r.enrollment_action === 'Update' || !isDate(r.date_submitted)) return [];
      const end = isDate(r.approved_on) ? r.approved_on : r.effective_date_actual;
      if (!isDate(end) || end < r.date_submitted) return [];
      if (end !== r.approved_on) guessed++;
      return [daysUntil(end, r.date_submitted)];
    }).sort((a, b) => a - b);
    const open = mine.map((e) => daysWaiting(e, today)).filter((d): d is number => d !== null);
    if (!days.length && !open.length) return null;
    return { payer, finished: days.length, typical: days.length ? middle(days) : null, fastest: days[0] ?? null, slowest: days.at(-1) ?? null, guessed, waiting: open.length, longest: open.length ? Math.max(...open) : null };
  }).filter((x): x is PayerSpeed => !!x);
  return out.sort((a, b) => (b.typical ?? -1) - (a.typical ?? -1) || a.payer.name.localeCompare(b.payer.name));
}
