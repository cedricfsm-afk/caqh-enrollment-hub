import type { Assignment, Enrollment, EnrollmentStatus, Payer } from '../../core/model/types';
import { inNetworkSince } from './lifecycle';

/** How far ahead a start date shows on Today. Payers often take two to four months. */
export const START_LEAD_DAYS = 120;

export interface NotReady { payer_id: string; name: string; status: EnrollmentStatus; /** Set when approved, but from a later day. */ from: string }

/** Payers asked for at this location that will not cover the provider on their first day, as things stand. */
export function notReady(a: Assignment, enrollments: Enrollment[], payers: Payer[]): NotReady[] {
  if (!a.first_day) return [];
  return enrollments.filter((e) => e.provider_id === a.provider_id && e.location_id === a.location_id && e.enrollment_action !== 'Termination').flatMap((e) => {
    const name = payers.find((p) => p.payer_id === e.payer_id)?.name;
    const since = inNetworkSince(e);
    if (!name || (since !== null && since <= a.first_day!)) return [];
    return [{ payer_id: e.payer_id, name, status: e.status, from: since ?? '' }];
  }).sort((x, y) => x.name.localeCompare(y.name));
}
