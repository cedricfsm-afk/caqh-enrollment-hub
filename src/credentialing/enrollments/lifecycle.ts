import { newId } from '../../core/model/id';
import { addDays, isoDate, todayIso } from '../../core/model/dates';
import type { Enrollment, EnrollmentAction, EnrollmentRound, FollowUp, Payer } from '../../core/model/types';

export const DEFAULT_FOLLOW_UP_DAYS = 14;
export const followUpDays = (p: Pick<Payer, 'follow_up_days'> | undefined): number => p?.follow_up_days || DEFAULT_FOLLOW_UP_DAYS;

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Same day `n` months later; the last day of the month when that day does not exist. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  return isoDate(new Date(y, m - 1 + n, Math.min(d, last)));
}

/**
 * Months between renewals. Medicare and state (fee-for-service) Medicaid revalidate at least every 5 years;
 * other plans recredential at least every 3. A payer's own setting wins.
 */
export function recredMonths(p: Payer): number {
  if (p.recred_months) return p.recred_months;
  if (p.payer_id === 'medicare' || p.payer_id === 'tmhp') return 60;
  const kind = `${p.category} ${p.payer_type ?? ''}`;
  return /medicaid|medicare/i.test(kind) && /\bffs\b|fee[- ]for[- ]service|\bstate\b|traditional/i.test(kind) ? 60 : 36;
}

/** Sent, and the payer has not decided. */
export const isOpen = (e: Pick<Enrollment, 'status'>): boolean => ['Submitted', 'In Review', 'Info Needed', 'Contract Sent'].includes(e.status);
/** The payer said yes. "Loaded" goes one step further: the payer's billing system has the provider. */
export const isApproved = (e: Pick<Enrollment, 'status'>): boolean => e.status === 'Approved' || e.status === 'Loaded';

/** Whole days since it was sent, while the payer still has it. */
export function daysWaiting(e: Enrollment, today = todayIso()): number | null {
  if (!isOpen(e) || !isDate(e.date_submitted)) return null;
  const ms = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.max(0, Math.round((ms(today) - ms(e.date_submitted)) / 86_400_000));
}

type RoundLike = Pick<Enrollment, 'enrollment_action' | 'status' | 'effective_date_actual'> & { recred_due?: string };
/** This record's rounds, newest first, the current one included. */
const rounds = (e: Enrollment): RoundLike[] => [e, ...(e.history ?? [])];

/** Since when the provider has been in network, or null when they are not (or left). */
export function inNetworkSince(e: Enrollment): string | null {
  let since: string | null = null;
  for (const r of rounds(e)) {
    if (!isApproved(r)) continue;
    if (r.enrollment_action === 'Termination') return since;
    since = r.effective_date_actual || since || '';
  }
  return since;
}
export const isInNetwork = (e: Enrollment): boolean => inNetworkSince(e) !== null;

export interface RecredDue { date: string; estimated: boolean }
/** When the next recredentialing is due: the date on file, else effective date + the payer's cycle. */
export function recredDue(e: Enrollment, payer: Payer): RecredDue | null {
  if (e.enrollment_action === 'Termination') return null;
  if (isDate(e.recred_due)) return { date: e.recred_due, estimated: false };
  // An address update does not restart the clock, so look past it when there is an older approval.
  const approved = rounds(e).filter((r) => isApproved(r) && r.enrollment_action !== 'Termination' && (isDate(r.recred_due) || isDate(r.effective_date_actual)));
  const base = approved.find((r) => r.enrollment_action !== 'Update') ?? approved[0];
  if (!base || !isInNetwork(e)) return null;
  if (isDate(base.recred_due)) return { date: base.recred_due, estimated: false };
  return { date: addMonths(base.effective_date_actual, recredMonths(payer)), estimated: true };
}
/** A recredentialing request is already being worked on. */
export const isRenewing = (e: Enrollment): boolean => e.enrollment_action === 'Recredential' && !isApproved(e) && e.status !== 'Denied';

/** Status change with the dates that go with it. Dates someone already filled in are kept. */
export function withStatus(e: Enrollment, status: Enrollment['status'], payer: Payer | undefined, today = todayIso()): Enrollment {
  const next: Enrollment = { ...e, status };
  if (status === e.status) return next;
  if (status === 'Submitted') {
    if (!next.date_submitted) next.date_submitted = today;
    if (!next.next_follow_up) next.next_follow_up = addDays(today, followUpDays(payer));
  }
  // The payer is waiting for us, so it goes on Today now.
  if (status === 'Info Needed') next.next_follow_up = today;
  if (isApproved(next)) {
    next.next_follow_up = '';
    if (!next.approved_on) next.approved_on = today;
  } else if (next.approved_on) next.approved_on = '';
  return next;
}

export function withFollowUp(e: Enrollment, f: Omit<FollowUp, 'id'>, next: string): Enrollment {
  const list = [{ ...f, id: newId() }, ...(e.follow_ups ?? [])];
  return { ...e, follow_ups: list.sort((a, b) => b.date.localeCompare(a.date)), next_follow_up: next };
}

/** Moves the current request into history and starts a clean one. Notes stay on the record. */
export function startRound(e: Enrollment, action: EnrollmentAction, today = todayIso()): Enrollment {
  const done: EnrollmentRound = {
    id: newId(), enrollment_action: e.enrollment_action, status: e.status, effective_date_requested: e.effective_date_requested,
    submission_channel: e.submission_channel, date_submitted: e.date_submitted, tracking_ref_no: e.tracking_ref_no,
    effective_date_actual: e.effective_date_actual, termination_reason: e.termination_reason, recred_due: e.recred_due ?? '', approved_on: e.approved_on ?? '', closed_on: today,
    ...(e.appeal_by ? { appeal_by: e.appeal_by, appeal_sent: e.appeal_sent ?? '' } : {}), ...(e.fee || e.fee_paid_on ? { fee: e.fee ?? '', fee_paid_on: e.fee_paid_on ?? '' } : {}),
  };
  return {
    ...e, enrollment_action: action, status: 'Draft', effective_date_requested: '', date_submitted: '', tracking_ref_no: '',
    effective_date_actual: '', termination_reason: '', missing_items_note: '', packet_ready: false, recred_due: '', approved_on: '', next_follow_up: '',
    ...(e.appeal_by || e.appeal_sent ? { appeal_by: '', appeal_sent: '' } : {}), ...(e.fee || e.fee_paid_on ? { fee: '', fee_paid_on: '' } : {}),
    history: [done, ...(e.history ?? [])],
  };
}
