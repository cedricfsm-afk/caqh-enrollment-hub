import { addDays, fmtDate, todayIso } from '../model/dates';
import { isTerminated, type Enrollment, type Location, type Provider } from '../model/types';
import { daysUntil } from '../readiness/engine';
import { toCsv } from '../export/format';

/** CAQH ProView asks for re-attestation every 120 days. */
export const CAQH_ATTEST_DAYS = 120;

export const CREDENTIAL_TYPES = ['License', 'DEA', 'Malpractice', 'Board Cert', 'CAQH Attestation', 'Document'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const WINDOWS = ['Expired', '0–30d', '31–60d', '61–90d', '90+d'] as const;
export type Window = (typeof WINDOWS)[number];

export const RENEWAL_STATUSES = ['Not Started', 'Requested', 'Received', 'Updated'] as const;
export type RenewalStatus = (typeof RENEWAL_STATUSES)[number];

/** Which stored field an item's date comes from, so inline edits write back to the right place. */
export type Source =
  | { kind: 'provider_field'; field: 'primary_license_exp' | 'dea_exp' | 'malpractice_exp' | 'board_cert_exp' | 'caqh_last_attest_date' }
  | { kind: 'provider_doc'; doc_type: string }
  | { kind: 'provider_license'; number: string }
  | { kind: 'location_doc'; doc_type: string };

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
  /** Date as stored (for CAQH: last attested). */
  stored_date: string;
  /** Date the item lapses (for CAQH: last attested + 120 days). */
  due: string;
  days: number;
  window: Window;
}

const isDate = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const deaApplies = (p: Provider) => !!p.dea_number.trim() && !/^(exempt|n\/?a)$/i.test(p.dea_number.trim());

export function windowOf(days: number): Window {
  if (days < 0) return 'Expired';
  if (days <= 30) return '0–30d';
  if (days <= 60) return '31–60d';
  if (days <= 90) return '61–90d';
  return '90+d';
}

export const providerName = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';
const initialsOf = (p: Provider) => `${p.legal_first_name.trim()[0] ?? ''}${p.legal_last_name.replace(/^SAMPLE-/, '').trim()[0] ?? ''}`.toUpperCase() || '?';
const locationName = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';

/**
 * Every dated credential. Blank or malformed dates and DEA "Exempt"/"N/A" are skipped.
 * Terminated providers are left out (deleted ones are gone from the store), so the queue, calendar,
 * CSV and .ics never list them.
 */
export function collectExpirations(providers: Provider[], locations: Location[], today = todayIso()): ExpirationItem[] {
  const out: ExpirationItem[] = [];
  const push = (base: Omit<ExpirationItem, 'days' | 'window'>) => {
    const days = daysUntil(base.due, today);
    out.push({ ...base, days, window: windowOf(days) });
  };
  for (const p of providers.filter((x) => !isTerminated(x))) {
    const who = { provider_id: p.provider_id, location_id: null, owner: providerName(p), initials: initialsOf(p), npi: p.individual_npi };
    const field = (type: CredentialType, f: Extract<Source, { kind: 'provider_field' }>['field'], detail: string) => {
      const v = p[f];
      if (isDate(v)) push({ ...who, id: `${p.provider_id}|${f}`, type, detail, stored_date: v, due: v });
    };
    field('License', 'primary_license_exp', `${p.primary_license_state || 'TX'} ${p.primary_license_number}`.trim());
    // Other active licenses from CAQH (the main one is primary_license_*).
    const mainNo = p.primary_license_number.trim().toUpperCase();
    for (const lic of p.licenses ?? []) {
      if (!isDate(lic.exp_date) || !lic.number.trim() || lic.number.trim().toUpperCase() === mainNo) continue;
      push({
        ...who, id: `${p.provider_id}|license|${lic.number}`, type: 'License',
        detail: [`${lic.state} ${lic.number}`.trim(), lic.type].filter(Boolean).join(' · '), stored_date: lic.exp_date, due: lic.exp_date,
      });
    }
    if (deaApplies(p)) field('DEA', 'dea_exp', p.dea_number);
    field('Malpractice', 'malpractice_exp', [p.malpractice_carrier, p.malpractice_policy_no].filter(Boolean).join(' · '));
    if (p.board_certified !== 'No') field('Board Cert', 'board_cert_exp', p.board_name);
    if (isDate(p.caqh_last_attest_date)) {
      push({
        ...who, id: `${p.provider_id}|caqh_last_attest_date`, type: 'CAQH Attestation', detail: p.caqh_id ? `CAQH ${p.caqh_id}` : '',
        stored_date: p.caqh_last_attest_date, due: addDays(p.caqh_last_attest_date, CAQH_ATTEST_DAYS),
      });
    }
    for (const d of p.documents) {
      if (isDate(d.expires_on)) push({ ...who, id: `${p.provider_id}|doc|${d.doc_type}`, type: 'Document', detail: d.doc_type, stored_date: d.expires_on, due: d.expires_on });
    }
  }
  for (const l of locations) {
    for (const d of l.documents) {
      if (!isDate(d.expires_on)) continue;
      push({
        id: `loc:${l.location_id}|doc|${d.doc_type}`, type: 'Document', detail: d.doc_type, provider_id: null, location_id: l.location_id,
        owner: locationName(l), initials: 'Group', npi: l.group_npi, stored_date: d.expires_on, due: d.expires_on,
      });
    }
  }
  return out;
}

export function sourceOf(item: ExpirationItem): Source {
  const [, second, third] = item.id.split('|');
  if (item.location_id) return { kind: 'location_doc', doc_type: third };
  if (second === 'doc') return { kind: 'provider_doc', doc_type: third };
  if (second === 'license') return { kind: 'provider_license', number: item.id.split('|').slice(2).join('|') };
  return { kind: 'provider_field', field: second as Extract<Source, { kind: 'provider_field' }>['field'] };
}

export interface Filters {
  types: CredentialType[]; // empty = all
  window: Window | null;
  search: string;
  /** Only items whose provider (or location, for group docs) has an enrollment with this payer. */
  payer_id: string;
  /** YYYY-MM-DD from the calendar. */
  day: string;
}
export const NO_FILTERS: Filters = { types: [], window: null, search: '', payer_id: '', day: '' };

export function applyFilters(items: ExpirationItem[], f: Filters, enrollments: Enrollment[]): ExpirationItem[] {
  const q = f.search.trim().toLowerCase();
  const withPayer = f.payer_id ? enrollments.filter((e) => e.payer_id === f.payer_id) : [];
  const provs = new Set(withPayer.map((e) => e.provider_id));
  const locs = new Set(withPayer.map((e) => e.location_id));
  return items.filter((i) =>
    (!f.types.length || f.types.includes(i.type))
    && (!f.window || i.window === f.window)
    && (!f.day || i.due === f.day)
    && (!f.payer_id || (i.provider_id ? provs.has(i.provider_id) : locs.has(i.location_id!)))
    && (!q || [i.owner, i.type, i.detail, i.npi].join(' ').toLowerCase().includes(q)));
}

export function countByWindow(items: ExpirationItem[]): Record<Window, number> {
  const c = Object.fromEntries(WINDOWS.map((w) => [w, 0])) as Record<Window, number>;
  for (const i of items) c[i.window]++;
  return c;
}

export type SortKey = 'owner' | 'type' | 'due' | 'renewal';
export function sortItems(items: ExpirationItem[], key: SortKey, dir: 1 | -1, renewal: Record<string, RenewalStatus>): ExpirationItem[] {
  const val = (i: ExpirationItem): string | number =>
    key === 'due' ? i.due : key === 'renewal' ? RENEWAL_STATUSES.indexOf(renewal[i.id] ?? 'Not Started') : key === 'owner' ? i.owner.toLowerCase() : i.type;
  return [...items].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x !== y) return (x < y ? -1 : 1) * dir;
    return a.due < b.due ? -1 : a.due > b.due ? 1 : a.owner.localeCompare(b.owner);
  });
}

export const RENEWAL_CSV_HEADERS = [
  'Provider_or_Group', 'NPI', 'Credential_Type', 'Detail', 'Due_Date', 'Days_Remaining', 'Window', 'Renewal_Status',
];
export function renewalCsv(items: ExpirationItem[], renewal: Record<string, RenewalStatus>): string {
  return toCsv(RENEWAL_CSV_HEADERS, items.map((i) => [
    i.owner, i.npi, i.type, i.detail, fmtDate(i.due), String(i.days), i.window, renewal[i.id] ?? 'Not Started',
  ]));
}
export const renewalFileName = (today = todayIso()) => `renewals-${today}.csv`;

/** ICS text escaping (RFC 5545 §3.3.11). */
const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const icsDate = (iso: string) => iso.replace(/-/g, '');

/**
 * PHI-free calendar: each event holds only credential type, initials and the date (design §8).
 * No names, numbers, NPIs or notes. All-day events with a 30-day reminder.
 */
export function toIcs(items: ExpirationItem[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CAQH Enrollment Hub//Expirations//EN', 'CALSCALE:GREGORIAN'];
  items.forEach((i, n) => {
    const label = i.type === 'Document' ? 'Document' : i.type;
    lines.push(
      'BEGIN:VEVENT',
      `UID:exp-${n}-${icsDate(i.due)}-${crypto.randomUUID()}@caqh-hub.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(i.due)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(i.due, 1))}`,
      `SUMMARY:${icsText(`${label} expires – ${i.initials}`)}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${label} – ${i.initials}`)}`, 'TRIGGER:-P30D', 'END:VALARM',
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
export const icsFileName = (today = todayIso()) => `expirations-${today}.ics`;
