import { inNetworkSince, isApproved, isOpen } from '../../credentialing/enrollments/lifecycle';
import { fmtDate } from '../../core/model/dates';
import type { Enrollment } from '../../core/model/types';

/** `yes` = can bill on that day. `check` = approved, but something on the record says look first. */
export type BillState = 'yes' | 'later' | 'check' | 'pending' | 'draft' | 'no' | 'none';
export interface BillCell { state: BillState; text: string }
/** States where the plans on the record matter: the provider is, or was, in network. */
export const showsPlans = (s: BillState): boolean => s === 'yes' || s === 'later' || s === 'check';

export const BILL_LABELS: Record<BillState, string> = {
  yes: 'Can bill', check: 'Check first', later: 'Starts later', pending: 'With the payer', draft: 'Not sent yet', no: 'Denied or ended', none: 'Not enrolled',
};

/** Whether a provider can bill this payer, for a visit on `day`. The effective date decides, not the approval. */
export function billCell(e: Enrollment | undefined, day: string): BillCell {
  if (!e) return { state: 'none', text: '' };
  if (e.enrollment_action === 'Termination' && isApproved(e)) {
    const before = inNetworkSince({ ...e, status: 'Draft' });
    // Ending an enrollment keeps its start date, so with no earlier request on file there is no end date to go by.
    if (before === null) return { state: 'check', text: 'Leaving, check the end date' };
    const until = e.effective_date_actual;
    if (before <= day && until && day < until) return { state: 'yes', text: `Until ${fmtDate(until)}` };
    return { state: 'no', text: until ? `Ended ${fmtDate(until)}` : 'Ended' };
  }
  const since = inNetworkSince(e);
  if (since === '') return { state: 'check', text: 'Approved, no start date' };
  if (since && since > day) return { state: 'later', text: `From ${fmtDate(since)}` };
  if (since) {
    if (e.enrollment_action === 'Recredential' && e.status === 'Denied') return { state: 'check', text: 'Renewal denied' };
    if (e.enrollment_action === 'Termination' && isOpen(e)) return { state: 'yes', text: 'Leaving' };
    return { state: 'yes', text: `Since ${fmtDate(since)}` };
  }
  if (e.status === 'Denied') return { state: 'no', text: 'Denied' };
  if (isOpen(e)) return { state: 'pending', text: e.status };
  return { state: 'draft', text: 'Draft' };
}
