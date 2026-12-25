import { newId } from '../core/model/id';
import { daysUntil } from '../credentialing/readiness/engine';

export const CUSTOMER_STATUSES = ['Trying it', 'Active', 'Ended'] as const;
export interface Customer {
  id: string; name: string; email: string; country: string; plan: string;
  status: (typeof CUSTOMER_STATUSES)[number];
  /** As typed, with its currency, e.g. "$299". */
  paid: string;
  paid_on: string; renews_on: string; notes: string;
}
export const blankCustomer = (): Customer => ({ id: newId(), name: '', email: '', country: '', plan: '', status: 'Trying it', paid: '', paid_on: '', renews_on: '', notes: '' });

export const RENEW_SOON_DAYS = 30;
export type Tone = 'ok' | 'soon' | 'bad' | 'info' | 'muted';
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/** Status in words. An active customer's renewal date speaks up by itself. `due` = renews within 30 days, or is past. */
export function customerState(c: Pick<Customer, 'status' | 'renews_on'>, today: string): { text: string; tone: Tone; due: boolean } {
  if (c.status === 'Ended') return { text: 'Ended', tone: 'muted', due: false };
  if (c.status === 'Trying it') return { text: 'Trying it', tone: 'info', due: false };
  const d = c.renews_on ? daysUntil(c.renews_on, today) : null;
  if (d === null || d > RENEW_SOON_DAYS) return { text: 'Active', tone: 'ok', due: false };
  if (d < 0) return { text: `Renewal ${days(-d)} late`, tone: 'bad', due: true };
  return { text: d ? `Renews in ${days(d)}` : 'Renews today', tone: 'soon', due: true };
}
