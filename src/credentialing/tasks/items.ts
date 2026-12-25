import { providerName } from '../../core/model/names';
import { addDays, todayIso } from '../../core/model/dates';
import { isTerminated, type Enrollment, type Location, type Payer, type Provider } from '../../core/model/types';
import { daysWaiting, followUpDays, isApproved, isOpen, isRenewing, recredDue } from '../enrollments/lifecycle';
import { type ExpirationItem, type RenewalStatus } from '../expirations/items';
import { openMatches } from '../checks/exclusions';
import { daysUntil } from '../readiness/engine';

export const TASK_TYPES = ['Exclusion match', 'Follow up', 'Fix denial', 'Send packet', 'Payer renewal', 'Expiring credential', 'Finish record'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export interface Task {
  id: string;
  type: TaskType;
  /** YYYY-MM-DD the work is due; '' = now. */
  due: string;
  /** Do now, or coming up in the next week. */
  when: 'now' | 'soon';
  provider_id: string | null;
  location_id: string | null;
  payer_id: string | null;
  who: string;
  /** Payer or credential. */
  what: string;
  where: string;
  why: string;
  /** Days since the payer got it. */
  waiting: number | null;
  owner: string;
}

/** Payer renewals show this many days ahead: Medicare takes them up to 7 months early, most plans ask about 4 months out. */
export const RENEWAL_LEAD_DAYS = 120;
export const CREDENTIAL_LEAD_DAYS = 30;
const SOON_DAYS = 7;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const locationName = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';
export const dueWords = (d: number): string => (d < 0 ? `${plural(-d, 'day')} late` : d === 0 ? 'due today' : `due in ${plural(d, 'day')}`);

export const expiryWords = (d: number): string => (d < 0 ? `Expired ${plural(-d, 'day')} ago` : d === 0 ? 'Expires today' : `Expires in ${plural(d, 'day')}`);

export interface TodayInput {
  providers: Provider[];
  locations: Location[];
  enrollments: Enrollment[];
  payers: Payer[];
  /** From collectExpirations. */
  expirations: ExpirationItem[];
  renewals: Record<string, RenewalStatus>;
}

/** One list of what needs a person, across every provider. At most one task per enrollment: the most pressing. */
export function todayTasks(s: TodayInput, today = todayIso()): Task[] {
  const prov = new Map(s.providers.filter((p) => !isTerminated(p)).map((p) => [p.provider_id, p]));
  const all = new Map(s.providers.map((p) => [p.provider_id, p]));
  const loc = new Map(s.locations.map((l) => [l.location_id, l]));
  const pay = new Map(s.payers.map((p) => [p.payer_id, p]));
  const out: Task[] = [];
  const soonEnd = addDays(today, SOON_DAYS);

  for (const e of s.enrollments) {
    // A terminated provider's requests to leave a payer still need chasing.
    const p = prov.get(e.provider_id) ?? (e.enrollment_action === 'Termination' ? all.get(e.provider_id) : undefined);
    const l = loc.get(e.location_id), y = pay.get(e.payer_id);
    if (!p || !l || !y) continue;
    // Same for a terminated facility.
    if (isTerminated(l) && e.enrollment_action !== 'Termination') continue;
    const add = (type: TaskType, due: string, why: string) => out.push({
      id: `${e.provider_id}|${e.location_id}|${e.payer_id}`, type, due, when: due && due > today ? 'soon' : 'now',
      provider_id: p.provider_id, location_id: l.location_id, payer_id: y.payer_id, who: providerName(p), what: y.name, where: locationName(l),
      why, waiting: daysWaiting(e, today), owner: e.owner_analyst,
    });
    const next = e.next_follow_up ?? '';
    if (next && next <= soonEnd) { add('Follow up', next, e.status === 'Info Needed' ? 'The payer asked for information' : e.status === 'Contract Sent' ? 'Contract sent, waiting for signatures' : `Follow-up ${dueWords(daysUntil(next, today))}`); continue; }
    if (next) continue; // planned for later
    if (e.status === 'Denied') { add('Fix denial', '', 'Denied, and no next step is set'); continue; }
    if (isOpen(e)) {
      const w = daysWaiting(e, today);
      if (e.status === 'Info Needed') add('Follow up', '', 'The payer asked for information');
      else if (w === null) add('Finish record', '', 'Sent, but the date submitted is blank');
      else if (w >= followUpDays(y)) add('Follow up', '', 'No follow-up date is set');
      continue;
    }
    if (e.status === 'Draft' && e.packet_ready) { add('Send packet', '', 'Packet is ready but not sent'); continue; }
    if (e.enrollment_action !== 'Termination' && !isRenewing(e)) {
      const r = recredDue(e, y);
      const d = r ? daysUntil(r.date, today) : null;
      if (r && d !== null && d <= RENEWAL_LEAD_DAYS) {
        // Inside the window it is work for now, whatever the due date.
        out.push({
          id: `${e.provider_id}|${e.location_id}|${e.payer_id}`, type: 'Payer renewal', due: r.date, when: 'now', provider_id: p.provider_id, location_id: l.location_id,
          payer_id: y.payer_id, who: providerName(p), what: y.name, where: locationName(l), why: `Recredentialing ${dueWords(d)}${r.estimated ? ' (estimate)' : ''}`, waiting: null, owner: e.owner_analyst,
        });
        continue;
      }
    }
    if (isApproved(e) && !e.effective_date_actual) add('Finish record', '', 'Approved, but the effective date is blank');
  }

  for (const i of s.expirations) {
    if (i.days === null || i.days > CREDENTIAL_LEAD_DAYS || s.renewals[i.id] === 'Updated') continue;
    // Provider-level payer renewals are listed from the enrollment above; the group's own one is not.
    if (i.type === 'Payer Renewal' && i.provider_id) continue;
    const status = s.renewals[i.id];
    out.push({
      id: i.id, type: i.type === 'Payer Renewal' ? 'Payer renewal' : 'Expiring credential', due: i.due, when: 'now', provider_id: i.provider_id, location_id: i.location_id, payer_id: null,
      who: i.owner, what: i.type === 'Document' ? i.detail : i.type, where: i.type === 'Document' ? '' : i.detail,
      why: `${expiryWords(i.days)}${status && status !== 'Not Started' ? ` · renewal ${status.toLowerCase()}` : ''}`,
      waiting: null, owner: '',
    });
  }
  for (const m of openMatches(s.providers, s.locations)) {
    out.push({
      id: `excl|${m.id}|${m.check.id}`, type: 'Exclusion match', due: '', when: 'now', provider_id: m.owner === 'provider' ? m.id : null, location_id: m.owner === 'location' ? m.id : null,
      payer_id: null, who: m.name, what: m.check.list, where: '', why: `${plural(m.check.matches.length, 'possible match').replace('matchs', 'matches')} to look at`, waiting: null, owner: '',
    });
  }
  const urgent = (t: Task) => (t.type === 'Exclusion match' ? 0 : 1);
  const rank = (t: Task) => (t.when === 'now' ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || urgent(a) - urgent(b) || (a.due || today).localeCompare(b.due || today) || a.who.localeCompare(b.who) || a.what.localeCompare(b.what));
}
