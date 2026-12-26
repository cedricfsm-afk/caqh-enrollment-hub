import { locationName, providerName } from '../../core/model/names';
import { inNetworkSince, isApproved, recredDue } from '../../credentialing/enrollments/lifecycle';
import type { ExpirationItem } from '../../credentialing/expirations/items';
import { fmtDate, todayIso } from '../../core/model/dates';
import { isTerminated, type Enrollment, type EnrollmentStatus, type Location, type Payer, type Provider } from '../../core/model/types';

export interface ReportInput {
  providers: Provider[];
  locations: Location[];
  enrollments: Enrollment[];
  payers: Payer[];
  /** Expiring credentials and missing documents, from the Expirations screen. */
  items: ExpirationItem[];
}
export interface ReportScope { kind: 'location' | 'provider'; id: string }
export interface ReportOptions { needs: boolean; notes: boolean }

export const REPORT_COLUMNS = ['Payer', 'Location', 'Request', 'Status', 'Submitted', 'In network since', 'Renewal due', 'Last update'] as const;
export interface ReportSection { name: string; npi: string; specialty: string; rows: string[][]; needs: string[] }
export interface Report { title: string; date: string; counts: Array<{ label: string; n: number }>; sections: ReportSection[]; groupNeeds: string[] }

/** Words a client understands, not our workflow terms. */
const CLIENT_STATUS: Record<EnrollmentStatus, string> = {
  Draft: 'Preparing application', Submitted: 'Submitted', 'In Review': 'In review with payer', 'Info Needed': 'Payer needs more information', 'Contract Sent': 'Contract to be signed', Approved: 'Approved', Loaded: 'Approved and set up for billing', Denied: 'Denied',
};
const NEED_DAYS = 90;

/**
 * Enrollment status for a client: one group location or one provider. Holds names, NPIs and dates only.
 * SSN, birth date, license numbers and internal comments never go in; follow-up notes only when asked.
 */
export function buildReport(d: ReportInput, scope: ReportScope, o: ReportOptions, today = todayIso()): Report {
  const loc = new Map(d.locations.map((l) => [l.location_id, l]));
  const pay = new Map(d.payers.map((p) => [p.payer_id, p]));
  // A terminated facility keeps only its requests to leave a payer.
  const mine = d.enrollments.filter((e) => (scope.kind === 'location' ? e.location_id === scope.id : e.provider_id === scope.id) && pay.has(e.payer_id) && loc.has(e.location_id)
    && (e.enrollment_action === 'Termination' || !isTerminated(loc.get(e.location_id)!)));
  const ids = new Set(mine.map((e) => e.provider_id));
  // A terminated provider stays only while a request to leave a payer is on the list.
  const people = d.providers.filter((p) => (scope.kind === 'provider' ? p.provider_id === scope.id : ids.has(p.provider_id) && (!isTerminated(p) || mine.some((e) => e.provider_id === p.provider_id && e.enrollment_action === 'Termination'))))
    .sort((a, b) => providerName(a).localeCompare(providerName(b)));
  const shown = new Set(people.map((p) => p.provider_id));
  const list = mine.filter((e) => shown.has(e.provider_id));
  // Renewals and exclusion checks are our work, not the client's.
  const need = (i: ExpirationItem) => i.type !== 'Payer Renewal' && !(i.type === 'Document' && i.detail === 'OIG/SAM Check') && (i.days === null || i.days <= NEED_DAYS);
  const words = (i: ExpirationItem) => {
    // The detail of a credential holds its number, so only the state is taken from it.
    const state = /^([A-Z]{2}) /.exec(i.detail)?.[1];
    const what = i.type === 'Document' ? i.detail : i.provider_id && state && i.type !== 'Malpractice' && i.type !== 'CAQH Attestation' ? `${state} ${i.type}` : i.type;
    return i.days === null ? `${what}: copy needed` : `${what}: ${i.days < 0 ? 'expired' : 'expires'} ${fmtDate(i.due)}`;
  };
  const needs = (is: ExpirationItem[]) => [...new Set(is.filter(need).map(words))];
  const at = scope.kind === 'location' ? loc.get(scope.id) : undefined;
  return {
    title: scope.kind === 'location' ? (at ? locationName(at) : '') : people[0] ? providerName(people[0]) : '',
    date: fmtDate(today),
    counts: (['Loaded', 'Approved', 'Contract Sent', 'Info Needed', 'In Review', 'Submitted', 'Draft', 'Denied'] as EnrollmentStatus[]).map((s) => ({ label: CLIENT_STATUS[s], n: list.filter((e) => e.status === s).length })),
    sections: people.map((p) => ({
      name: `${providerName(p)}${p.degree ? `, ${p.degree}` : ''}`, npi: p.individual_npi, specialty: p.primary_specialty,
      rows: list.filter((e) => e.provider_id === p.provider_id)
        .sort((a, b) => (pay.get(a.payer_id)!.sort_order - pay.get(b.payer_id)!.sort_order))
        .map((e) => {
          const payer = pay.get(e.payer_id)!;
          const due = recredDue(e, payer);
          const since = inNetworkSince(e);
          const last = e.follow_ups?.[0];
          return [
            isApproved(e) && e.plans?.length ? `${payer.name} (${e.plans.join(', ')})` : payer.name, locationName(loc.get(e.location_id)!), e.enrollment_action, CLIENT_STATUS[e.status], e.date_submitted ? fmtDate(e.date_submitted) : '',
            since ? fmtDate(since) : since === '' ? 'Yes' : '', due ? `${fmtDate(due.date)}${due.estimated ? ' (est.)' : ''}` : '',
            last ? (o.notes ? `${fmtDate(last.date)}: ${last.note}` : fmtDate(last.date)) : '',
          ];
        }),
      needs: o.needs ? needs(d.items.filter((i) => i.provider_id === p.provider_id)) : [],
    })),
    groupNeeds: o.needs && at ? needs(d.items.filter((i) => !i.provider_id && i.location_id === at.location_id)) : [],
  };
}

export const reportFileName = (r: Report, ext: string, today = todayIso()): string =>
  `status-${r.title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report'}-${today}.${ext}`;
