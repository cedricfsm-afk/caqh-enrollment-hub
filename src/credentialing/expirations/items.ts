import { locationName, providerName } from '../../core/model/names';
import { addDays, fmtDate, todayIso } from '../../core/model/dates';
import { MAIN_DEA, cdsList, deaApplies, deaList, licensesOf } from '../../core/model/credentials';
import { facilityDocs, type ChecklistEdits } from '../checklists/store';
import { recredDue } from '../enrollments/lifecycle';
import { GROUP_DOC_TYPES, isTerminated, type Enrollment, type Location, type Payer, type Provider } from '../../core/model/types';
import type { ReadinessIndex } from '../readiness/batch';
import { daysUntil } from '../readiness/engine';
import { toCsv } from '../../files/format';

/** CAQH ProView asks for re-attestation every 120 days. */
export const CAQH_ATTEST_DAYS = 120;

export const CREDENTIAL_TYPES = ['License', 'DEA', 'State CDS/CSR', 'Malpractice', 'Board Cert', 'CAQH Attestation', 'Payer Renewal', 'Payer Contract', 'Hospital Privileges', 'Document'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];
/** These come up for renewal; the rest expire. */
export const isDueType = (t: CredentialType): boolean => t === 'Payer Renewal' || t === 'Payer Contract' || t === 'Hospital Privileges';

export const WINDOWS = ['Expired', '0–30d', '31–60d', '61–90d', '90+d'] as const;
export type Window = (typeof WINDOWS)[number];
/** Queue group for documents a payer needs that are not on file. They have no date. */
export const MISSING_DOCS = 'Missing Docs';
export type QueueGroup = Window | typeof MISSING_DOCS;

export const RENEWAL_STATUSES = ['Not Started', 'Requested', 'Received', 'Updated'] as const;
export type RenewalStatus = (typeof RENEWAL_STATUSES)[number];

/** Which stored field an item's date comes from, so inline edits write back to the right place. */
export type Source =
  | { kind: 'provider_field'; field: 'primary_license_exp' | 'dea_exp' | 'malpractice_exp' | 'board_cert_exp' | 'caqh_last_attest_date' }
  | { kind: 'provider_doc'; doc_type: string }
  | { kind: 'provider_license'; number: string }
  | { kind: 'provider_dea'; id: string }
  | { kind: 'provider_cds'; id: string }
  | { kind: 'enrollment'; location_id: string; payer_id: string }
  | { kind: 'location_doc'; doc_type: string }
  | { kind: 'privilege'; id: string }
  | { kind: 'contract'; payer_id: string }
  | { kind: 'location_field'; field: 'group_license_exp_date' | 'group_malpractice_exp_date' | 'medicare_revalidation_due' | 'medicaid_renewal_due' };

export interface ExpirationItem {
  /** Stable id: renewal status is keyed by it. */
  id: string;
  type: CredentialType;
  /** e.g. the license number or document name. */
  detail: string;
  provider_id: string | null;
  location_id: string | null;
  owner: string;
  initials: string;
  npi: string;
  /** Payers this touches: those the provider (or anyone at the location) is enrolled with; for a missing document, those that need it. */
  payer_ids: string[];
  /** Date as stored (for CAQH: last attested). '' for a missing document. */
  stored_date: string;
  /** Date the item lapses (for CAQH: last attested + 120 days). '' for a missing document. */
  due: string;
  days: number | null;
  window: QueueGroup;
}

const isDate = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function windowOf(days: number): Window {
  if (days < 0) return 'Expired';
  if (days <= 30) return '0–30d';
  if (days <= 60) return '31–60d';
  if (days <= 90) return '61–90d';
  return '90+d';
}

const initialsOf = (p: Provider) => `${p.legal_first_name.trim()[0] ?? ''}${p.legal_last_name.replace(/^SAMPLE-/, '').trim()[0] ?? ''}`.toUpperCase() || '?';

/** Enrollments that still matter: not for a terminated provider or facility, and not a request to leave the payer. */
const liveEnrollments = (enrollments: Enrollment[], providers: Provider[], locations: Location[]): Enrollment[] => {
  const active = new Set(providers.filter((p) => !isTerminated(p)).map((p) => p.provider_id));
  const closed = new Set(locations.filter(isTerminated).map((l) => l.location_id));
  return enrollments.filter((e) => active.has(e.provider_id) && !closed.has(e.location_id) && e.enrollment_action !== 'Termination');
};

/**
 * Every dated credential. Blank or malformed dates and DEA "Exempt"/"N/A" are skipped.
 * Terminated providers and facilities are left out (deleted ones are gone from the store), so the queue, calendar,
 * CSV and .ics never list them.
 */
export function collectExpirations(providers: Provider[], locations: Location[], enrollments: Enrollment[], today = todayIso(), payers: Payer[] = []): ExpirationItem[] {
  const out: ExpirationItem[] = [];
  const live = liveEnrollments(enrollments, providers, locations);
  const payersOf = (match: (e: Enrollment) => boolean) => [...new Set(live.filter(match).map((e) => e.payer_id))];
  const push = (base: Omit<ExpirationItem, 'days' | 'window'>) => {
    const days = daysUntil(base.due, today);
    out.push({ ...base, days, window: windowOf(days) });
  };
  for (const p of providers.filter((x) => !isTerminated(x))) {
    const who = {
      provider_id: p.provider_id, location_id: null, owner: providerName(p), initials: initialsOf(p), npi: p.individual_npi,
      payer_ids: payersOf((e) => e.provider_id === p.provider_id),
    };
    const field = (type: CredentialType, f: Extract<Source, { kind: 'provider_field' }>['field'], detail: string) => {
      const v = p[f];
      if (isDate(v)) push({ ...who, id: `${p.provider_id}|${f}`, type, detail, stored_date: v, due: v });
    };
    field('License', 'primary_license_exp', `${licensesOf(p).find((l) => l.main)?.state || p.primary_license_state} ${p.primary_license_number}`.trim());
    // Other active licenses from CAQH (the main one is primary_license_*).
    const mainNo = p.primary_license_number.trim().toUpperCase();
    for (const lic of p.licenses ?? []) {
      if (!isDate(lic.exp_date) || !lic.number.trim() || lic.number.trim().toUpperCase() === mainNo) continue;
      push({
        ...who, id: `${p.provider_id}|license|${lic.number}`, type: 'License',
        detail: [`${lic.state} ${lic.number}`.trim(), lic.type].filter(Boolean).join(' · '), stored_date: lic.exp_date, due: lic.exp_date,
      });
    }
    if (deaApplies(p)) field('DEA', 'dea_exp', [p.dea_state, p.dea_number].filter(Boolean).join(' '));
    for (const r of deaList(p)) {
      if (r.id !== MAIN_DEA && isDate(r.exp_date)) push({ ...who, id: `${p.provider_id}|dea|${r.id}`, type: 'DEA', detail: `${r.state} ${r.number}`.trim(), stored_date: r.exp_date, due: r.exp_date });
    }
    for (const r of cdsList(p)) {
      if (isDate(r.exp_date)) push({ ...who, id: `${p.provider_id}|cds|${r.id}`, type: 'State CDS/CSR', detail: `${r.state} ${r.number}`.trim(), stored_date: r.exp_date, due: r.exp_date });
    }
    for (const e of live.filter((x) => x.provider_id === p.provider_id)) {
      const payer = payers.find((y) => y.payer_id === e.payer_id);
      const l = locations.find((x) => x.location_id === e.location_id);
      const r = payer && l ? recredDue(e, payer) : null;
      if (!r) continue;
      push({
        ...who, id: `${p.provider_id}|recred|${e.location_id}|${e.payer_id}`, type: 'Payer Renewal', payer_ids: [e.payer_id],
        detail: `${payer!.name} · ${locationName(l!)}${r.estimated ? ' (estimate)' : ''}`, stored_date: r.estimated ? '' : r.date, due: r.date,
      });
    }
    field('Malpractice', 'malpractice_exp', [p.malpractice_carrier, p.malpractice_policy_no].filter(Boolean).join(' · '));
    if (p.board_certified !== 'No') field('Board Cert', 'board_cert_exp', p.board_name);
    if (isDate(p.caqh_last_attest_date)) {
      push({
        ...who, id: `${p.provider_id}|caqh_last_attest_date`, type: 'CAQH Attestation', detail: p.caqh_id ? `CAQH ${p.caqh_id}` : '',
        stored_date: p.caqh_last_attest_date, due: addDays(p.caqh_last_attest_date, CAQH_ATTEST_DAYS),
      });
    }
    for (const h of p.hospital_privileges ?? []) {
      if (isDate(h.reappointment_date) && h.status !== 'Ended') push({ ...who, id: `${p.provider_id}|privilege|${h.id}`, type: 'Hospital Privileges', detail: h.hospital_name, stored_date: h.reappointment_date, due: h.reappointment_date });
    }
    for (const d of p.documents) {
      if (isDate(d.expires_on)) push({ ...who, id: `${p.provider_id}|doc|${d.doc_type}`, type: 'Document', detail: d.doc_type, stored_date: d.expires_on, due: d.expires_on });
    }
  }
  for (const l of locations.filter((x) => !isTerminated(x))) {
    const who = {
      provider_id: null, location_id: l.location_id, owner: locationName(l), initials: 'Group', npi: l.group_npi,
      payer_ids: payersOf((e) => e.location_id === l.location_id),
    };
    const field = (type: CredentialType, f: Extract<Source, { kind: 'location_field' }>['field'], detail: string[]) => {
      const v = l[f];
      if (isDate(v)) push({ ...who, id: `loc:${l.location_id}|field|${f}`, type, detail: detail.filter(Boolean).join(' · '), stored_date: v, due: v });
    };
    field('License', 'group_license_exp_date', ['Group license', `${l.group_license_state ?? ''} ${l.group_license_number ?? ''}`.trim(), l.group_license_type ?? '']);
    field('Malpractice', 'group_malpractice_exp_date', ['Group liability', l.group_malpractice_carrier ?? '', l.group_malpractice_policy_no ?? '']);
    field('Payer Renewal', 'medicare_revalidation_due', ['Group Medicare revalidation']);
    field('Payer Renewal', 'medicaid_renewal_due', ['Group Medicaid renewal']);
    for (const [id, c] of Object.entries(l.payer_setup ?? {})) {
      if (!isDate(c.renewal) || c.contract === 'Ended') continue;
      push({
        ...who, id: `loc:${l.location_id}|contract|${id}`, type: 'Payer Contract', owner: l.group_name || locationName(l), payer_ids: [id],
        detail: payers.find((y) => y.payer_id === id)?.name ?? id, stored_date: c.renewal, due: c.renewal,
      });
    }
    for (const d of l.documents) {
      if (isDate(d.expires_on)) push({ ...who, id: `loc:${l.location_id}|doc|${d.doc_type}`, type: 'Document', detail: d.doc_type, stored_date: d.expires_on, due: d.expires_on });
    }
  }
  return out;
}

/**
 * Documents not on file that a payer needs, taken from the readiness findings (rules `doc.*`), plus what a facility's own checklist needs.
 * One row per document: a provider document once per provider, a group document once per location.
 * A document on file but past its date is a dated item (Expired), not a missing one.
 */
export function collectMissingDocs(
  providers: Provider[], locations: Location[], enrollments: Enrollment[], readiness: Pick<ReadinessIndex, 'byEnrollment'>, checklists: ChecklistEdits = {},
): ExpirationItem[] {
  const prov = new Map(providers.map((p) => [p.provider_id, p]));
  const loc = new Map(locations.map((l) => [l.location_id, l]));
  const out = new Map<string, ExpirationItem>();
  for (const e of liveEnrollments(enrollments, providers, locations)) {
    const p = prov.get(e.provider_id)!, l = loc.get(e.location_id);
    if (!l) continue;
    for (const { rule } of readiness.byEnrollment.get(`${e.provider_id}|${e.location_id}|${e.payer_id}`)?.findings ?? []) {
      if (!rule.startsWith('doc.')) continue;
      const doc = rule.slice('doc.'.length);
      const group = (GROUP_DOC_TYPES as readonly string[]).includes(doc);
      if ((group ? l : p).documents.some((d) => d.doc_type === doc && d.file_present)) continue;
      const id = `${group ? `loc:${l.location_id}` : p.provider_id}|doc|${doc}`;
      const seen = out.get(id);
      if (seen) {
        if (!seen.payer_ids.includes(e.payer_id)) seen.payer_ids.push(e.payer_id);
        continue;
      }
      out.set(id, {
        id, type: 'Document', detail: doc, payer_ids: [e.payer_id], stored_date: '', due: '', days: null, window: MISSING_DOCS,
        ...(group
          ? { provider_id: null, location_id: l.location_id, owner: locationName(l), initials: 'Group', npi: l.group_npi }
          : { provider_id: p.provider_id, location_id: null, owner: providerName(p), initials: initialsOf(p), npi: p.individual_npi }),
      });
    }
  }
  // A facility that enrolls as itself needs its own papers, whether or not any provider is enrolled there.
  for (const l of locations.filter((x) => !isTerminated(x))) {
    for (const doc of facilityDocs(l, checklists)) {
      const id = `loc:${l.location_id}|doc|${doc}`;
      if (out.has(id) || l.documents.some((d) => d.doc_type === doc && d.file_present)) continue;
      out.set(id, {
        id, type: 'Document', detail: doc, payer_ids: [], stored_date: '', due: '', days: null, window: MISSING_DOCS,
        provider_id: null, location_id: l.location_id, owner: locationName(l), initials: 'Group', npi: l.group_npi,
      });
    }
  }
  return [...out.values()];
}

export function sourceOf(item: ExpirationItem): Source {
  const [, second, third] = item.id.split('|');
  if (item.location_id && second === 'field') return { kind: 'location_field', field: third as Extract<Source, { kind: 'location_field' }>['field'] };
  if (item.location_id && second === 'contract') return { kind: 'contract', payer_id: third };
  if (item.location_id) return { kind: 'location_doc', doc_type: third };
  if (second === 'doc') return { kind: 'provider_doc', doc_type: third };
  if (second === 'privilege') return { kind: 'privilege', id: third };
  if (second === 'dea') return { kind: 'provider_dea', id: third };
  if (second === 'cds') return { kind: 'provider_cds', id: third };
  if (second === 'recred') return { kind: 'enrollment', location_id: third, payer_id: item.id.split('|')[3] };
  if (second === 'license') return { kind: 'provider_license', number: item.id.split('|').slice(2).join('|') };
  return { kind: 'provider_field', field: second as Extract<Source, { kind: 'provider_field' }>['field'] };
}

export interface Filters {
  types: CredentialType[]; // empty = all
  window: QueueGroup | null;
  search: string;
  /** Only items that touch this payer. */
  payer_id: string;
  /** YYYY-MM-DD from the calendar. */
  day: string;
}
export const NO_FILTERS: Filters = { types: [], window: null, search: '', payer_id: '', day: '' };

export function applyFilters(items: ExpirationItem[], f: Filters): ExpirationItem[] {
  const q = f.search.trim().toLowerCase();
  return items.filter((i) =>
    (!f.types.length || f.types.includes(i.type))
    && (!f.window || i.window === f.window)
    && (!f.day || i.due === f.day)
    && (!f.payer_id || i.payer_ids.includes(f.payer_id))
    && (!q || [i.owner, i.type, i.detail, i.npi].join(' ').toLowerCase().includes(q)));
}

export function countByWindow(items: ExpirationItem[]): Record<QueueGroup, number> {
  const c = Object.fromEntries([...WINDOWS, MISSING_DOCS].map((w) => [w, 0])) as Record<QueueGroup, number>;
  for (const i of items) c[i.window]++;
  return c;
}

export type SortKey = 'owner' | 'type' | 'due' | 'renewal';
/** Missing documents have no date, so a sort by date keeps them last either way. */
export function sortItems(items: ExpirationItem[], key: SortKey, dir: 1 | -1, renewal: Record<string, RenewalStatus>): ExpirationItem[] {
  const val = (i: ExpirationItem): string | number =>
    key === 'due' ? i.due : key === 'renewal' ? RENEWAL_STATUSES.indexOf(renewal[i.id] ?? 'Not Started') : key === 'owner' ? i.owner.toLowerCase() : i.type;
  return [...items].sort((a, b) => {
    if (key === 'due' && !a.due !== !b.due) return a.due ? -1 : 1;
    const x = val(a), y = val(b);
    if (x !== y) return (x < y ? -1 : 1) * dir;
    return a.due < b.due ? -1 : a.due > b.due ? 1 : a.owner.localeCompare(b.owner);
  });
}

export const RENEWAL_CSV_HEADERS = [
  'Provider_or_Group', 'NPI', 'Credential_Type', 'Detail', 'Due_Date', 'Days_Remaining', 'Window', 'Renewal_Status', 'Affected_Payers',
];
export function renewalCsv(items: ExpirationItem[], renewal: Record<string, RenewalStatus>, payerName: (id: string) => string): string {
  return toCsv(RENEWAL_CSV_HEADERS, items.map((i) => [
    i.owner, i.npi, i.type, i.detail, fmtDate(i.due), i.days === null ? '' : String(i.days), i.window, renewal[i.id] ?? 'Not Started',
    i.payer_ids.map(payerName).join('; '),
  ]));
}
export const renewalFileName = (today = todayIso()) => `renewals-${today}.csv`;

/** ICS text escaping (RFC 5545 §3.3.11). */
const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const icsDate = (iso: string) => iso.replace(/-/g, '');

/**
 * PHI-free calendar: each event holds only credential type, initials and the date (design §8).
 * No names, numbers, NPIs or notes. Missing documents have no date and are skipped. All-day events with a 30-day reminder.
 */
export function toIcs(items: ExpirationItem[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ProviderKeep//Expirations//EN', 'CALSCALE:GREGORIAN'];
  items.filter((i) => i.due).forEach((i, n) => {
    const label = i.type === 'Document' ? 'Document' : i.type;
    lines.push(
      'BEGIN:VEVENT',
      `UID:exp-${n}-${icsDate(i.due)}-${crypto.randomUUID()}@providerkeep.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(i.due)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(i.due, 1))}`,
      `SUMMARY:${icsText(`${label} ${isDueType(i.type) ? 'due' : 'expires'} – ${i.initials}`)}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${label} – ${i.initials}`)}`, 'TRIGGER:-P30D', 'END:VALARM',
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
export const icsFileName = (today = todayIso()) => `expirations-${today}.ics`;
