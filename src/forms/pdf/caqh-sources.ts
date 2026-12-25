import { fmtDate } from '../../core/model/dates';
import type {
  Assignment, CaqhAddress, CaqhPracticeLocation, CaqhProfile, Location, MalpracticePolicy, PostgradTraining, Provider, ProviderLicense, WorkHistoryItem,
} from '../../core/model/types';
import { EXPLAIN_LINES, QUESTION_NOS, answerFor, explainLines, explained } from '../../core/model/disclosures';
import { normalizeAddress } from '../../credentialing/readiness/hygiene';
import { formatSchedule } from '../../core/model/schedule';
import { digitsOnly, maskSsn } from '../../core/model/ssn';

/** What a fill can read. `caqhLocation` is the provider's CAQH practice location that matches the chosen location. */
export interface ExtraContext {
  provider: Provider;
  location: Location | null;
  assignment: Assignment | null;
  caqhLocation: CaqhPracticeLocation | null;
}

export interface ExtraSource {
  key: string;
  label: string;
  group: 'Provider' | 'CAQH details' | 'Location';
  /** Value as text, already formatted (dates MM-DD-YYYY, months MM/YYYY, Yes/No). */
  get: (c: ExtraContext) => string;
}

const date = (s?: string) => fmtDate(s ?? '');
/** YYYY-MM or YYYY-MM-DD → MM/YYYY. 'Present' passes through. */
export const month = (s?: string): string => {
  const m = (s ?? '').match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}/${m[1]}` : s ?? '';
};
const range = (a?: string, b?: string) => (a || b ? `${month(a)} to ${month(b) || 'Present'}` : '');
const join = (...xs: Array<string | undefined>) => xs.map((x) => x?.trim()).filter(Boolean).join(', ');
const street = (a?: Partial<CaqhAddress> | null) => join(a?.address_1, a?.address_2);
const prof = (c: ExtraContext): Partial<CaqhProfile> => c.provider.caqh_profile ?? {};

/**
 * Current jobs first (latest start first), then past jobs (latest end first).
 * A current job at the chosen location (same name or street) goes first of all.
 */
export function jobsInFormOrder(work: WorkHistoryItem[], here?: { names: string[]; street: string }): WorkHistoryItem[] {
  const atHere = (w: WorkHistoryItem) => !!here && (here.names.includes(w.organization.trim().toLowerCase())
    || (!!here.street && !!w.address_1 && normalizeAddress(w.address_1) === here.street));
  const cur = work.filter((w) => w.end_date === 'Present' || !w.end_date)
    .sort((a, b) => Number(atHere(b)) - Number(atHere(a)) || b.start_date.localeCompare(a.start_date));
  const past = work.filter((w) => !(w.end_date === 'Present' || !w.end_date))
    .sort((a, b) => b.end_date.localeCompare(a.end_date) || b.start_date.localeCompare(a.start_date));
  return [...cur, ...past];
}

/** The CAQH practice location at the same street + ZIP as the chosen location (else the same name). */
export function matchCaqhLocation(p: Provider, l: Location | null): CaqhPracticeLocation | null {
  if (!l) return null;
  const list = p.caqh_practice_locations ?? [];
  const z = (s: string) => s.slice(0, 5);
  return list.find((c) => c.address_1.trim() && normalizeAddress(c.address_1) === normalizeAddress(l.service_address_1) && z(c.zip) === z(l.service_zip))
    ?? list.find((c) => c.name.trim() && [l.service_location_name, l.dba_name, l.group_name].some((n) => n.trim().toLowerCase() === c.name.trim().toLowerCase()))
    ?? null;
}

// ---- office hours: "Mon 8:00 AM-5:00 PM; Tue ..." split into the TSCA morning / afternoon / evening boxes ----
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const toMin = (t: string): number | null => {
  const m = t.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M?\.?$/i);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0);
  return h * 60 + Number(m[2] ?? 0);
};
const fromMin = (n: number) => {
  const h = Math.floor(n / 60), mm = n % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
};
/** Day index → [start, end] in minutes, from an office-hours string. */
export function parseHours(s: string): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  for (const part of s.split(/[;\n]/)) {
    const m = part.trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(.+?)\s*[-–]\s*(.+)$/);
    if (!m) continue;
    const d = DAY.findIndex((x) => x.toLowerCase() === m[1].toLowerCase());
    const a = toMin(m[2]), b = toMin(m[3]);
    if (d >= 0 && a !== null && b !== null && b > a) out.set(d, [a, b]);
  }
  return out;
}
const NOON = 12 * 60, FIVE = 17 * 60;
function slot(h: Map<number, [number, number]>, d: number, part: 'morning' | 'afternoon' | 'evening' | 'hours' | 'closed'): string {
  if (!h.size) return '';
  const r = h.get(d);
  if (part === 'closed') return r ? 'No' : 'Yes';
  if (!r) return '';
  const [a, b] = r;
  const cut = (x: number, y: number) => (Math.min(b, y) > Math.max(a, x) ? `${fromMin(Math.max(a, x))}-${fromMin(Math.min(b, y))}` : '');
  if (part === 'morning') return cut(0, NOON);
  if (part === 'afternoon') return cut(NOON, FIVE);
  if (part === 'evening') return cut(FIVE, 24 * 60);
  const n = (b - a) / 60;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
/** Office hours: the provider's at this location, else the location schedule, else CAQH. */
export const officeHours = (c: Pick<ExtraContext, 'assignment' | 'location' | 'caqhLocation'>): string =>
  c.assignment?.office_hours?.trim() || formatSchedule(c.location?.schedule) || c.caqhLocation?.details?.office_hours || '';
const hoursOf = (c: ExtraContext) => parseHours(officeHours(c));

/** The credentialing contact for the chosen location (named for it), else the primary one, else the first. */
type Contact = { name: string; title: string; phone: string; fax: string; email: string } & CaqhAddress;

/**
 * Credentialing contact: the one entered on the location, else the provider's CAQH contact for this location.
 * A location contact uses the location's correspondence address (else its service address).
 */
export function credContact(c: ExtraContext): Contact | null {
  const l = c.location;
  if (l && (l.cred_contact_name || l.cred_contact_phone || l.cred_contact_email)) {
    const corr = l.correspondence_address_same !== 'Yes' && l.correspondence_address_1;
    return {
      name: l.cred_contact_name ?? '', title: l.cred_contact_title ?? '', phone: l.cred_contact_phone ?? '',
      fax: l.cred_contact_fax ?? '', email: l.cred_contact_email ?? '',
      address_1: corr ? l.correspondence_address_1 : l.service_address_1, address_2: corr ? '' : l.service_address_2,
      city: corr ? l.correspondence_city : l.service_city, state: corr ? l.correspondence_state : l.service_state,
      zip: corr ? l.correspondence_zip : l.service_zip,
    };
  }
  return caqhCredContact(c);
}

function caqhCredContact(c: ExtraContext): Contact | null {
  const list = prof(c).credentialing_contacts ?? [];
  const names = [c.caqhLocation?.name, c.location?.service_location_name, c.location?.dba_name].filter((x): x is string => !!x?.trim()).map((x) => x.trim().toLowerCase());
  return list.find((x) => names.some((n) => x.locations.toLowerCase().includes(n))) ?? list.find((x) => x.primary === 'Yes') ?? list[0] ?? null;
}

const lic = (c: ExtraContext, i: number): Partial<ProviderLicense> => (c.provider.licenses ?? [])[i] ?? {};
const pol = (c: ExtraContext, i: number): Partial<MalpracticePolicy> => (c.provider.malpractice_policies ?? [])[i] ?? {};
const here = (c: ExtraContext) => ({
  names: [c.caqhLocation?.name, c.location?.service_location_name, c.location?.dba_name, c.location?.group_name]
    .filter((x): x is string => !!x?.trim()).map((x) => x.trim().toLowerCase()),
  street: c.location?.service_address_1 ? normalizeAddress(c.location.service_address_1) : '',
});
const job = (c: ExtraContext, i: number): Partial<WorkHistoryItem> => jobsInFormOrder(c.provider.work_history ?? [], here(c))[i] ?? {};
const yesIf = (b: boolean | undefined) => (b === undefined ? '' : b ? 'Yes' : 'No');

const S = (key: string, label: string, get: ExtraSource['get'], group: ExtraSource['group'] = 'CAQH details'): ExtraSource => ({ key, label, group, get });
const n = (i: number) => `#${i + 1}`;

export const EXTRA_SOURCES: ExtraSource[] = [
  // ---- person ----
  S('caqh.provider_type', 'Type of professional (CAQH provider type, else degree)', (c) => prof(c).provider_type || c.provider.degree),
  S('caqh.other_names', 'Used other names (Yes/No)', (c) => prof(c).other_names ?? ''),
  S('caqh.home.street', 'Home address (street)', (c) => street(prof(c).home)),
  S('caqh.home.city', 'Home city', (c) => prof(c).home?.city ?? ''),
  S('caqh.home.state', 'Home state', (c) => prof(c).home?.state ?? ''),
  S('caqh.home.zip', 'Home ZIP', (c) => prof(c).home?.zip ?? ''),
  S('caqh.home_phone', 'Home phone (else cell)', (c) => prof(c).home_phone || prof(c).cell_phone || ''),
  S('caqh.mail.street', 'Correspondence address (street; home if none)', (c) => street(prof(c).mailing ?? prof(c).home)),
  S('caqh.mail.city', 'Correspondence city', (c) => (prof(c).mailing ?? prof(c).home)?.city ?? ''),
  S('caqh.mail.state', 'Correspondence state', (c) => (prof(c).mailing ?? prof(c).home)?.state ?? ''),
  S('caqh.mail.zip', 'Correspondence ZIP', (c) => (prof(c).mailing ?? prof(c).home)?.zip ?? ''),
  S('caqh.corr_phone', 'Correspondence phone (else cell / home)', (c) => prof(c).correspondence_phone || prof(c).cell_phone || prof(c).home_phone || ''),
  S('caqh.corr_fax', 'Correspondence fax', (c) => prof(c).correspondence_fax ?? ''),
  S('caqh.email', 'Primary e-mail', (c) => prof(c).email ?? ''),
  S('caqh.birth_place', 'Place of birth (City, ST)', (c) => {
    const p = prof(c);
    return join(p.birth_city, p.birth_state, p.birth_country && !/^(us|usa|united states)/i.test(p.birth_country) ? p.birth_country : '');
  }),
  S('caqh.citizenship', 'Citizenship', (c) => {
    const p = prof(c);
    return p.us_citizen === 'Yes' ? 'US' : p.citizenship_country ?? '';
  }),
  S('caqh.visa', 'Visa number / status', (c) => [prof(c).visa_number, prof(c).visa_status].filter(Boolean).join(' / ')),
  S('caqh.work_eligible', 'Eligible to work in US (Yes/No; Yes if US citizen)', (c) => prof(c).work_eligible || (prof(c).us_citizen === 'Yes' ? 'Yes' : '')),
  S('caqh.military', 'US military service (Yes/No)', (c) => prof(c).military_served ?? ''),
  S('caqh.military_active', 'Active / reserve military duty (Yes/No)', (c) => prof(c).military_active ?? ''),
  // ---- education ----
  ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
    S(`caqh.edu.${i}.school`, `School ${n(i)} name`, (c) => prof(c).education?.[i]?.school ?? (i === 0 && !prof(c).education?.length ? c.provider.medical_school : '')),
    S(`caqh.edu.${i}.street`, `School ${n(i)} address`, (c) => street(prof(c).education?.[i])),
    S(`caqh.edu.${i}.city`, `School ${n(i)} city`, (c) => prof(c).education?.[i]?.city ?? ''),
    S(`caqh.edu.${i}.state`, `School ${n(i)} state`, (c) => prof(c).education?.[i]?.state ?? ''),
    S(`caqh.edu.${i}.zip`, `School ${n(i)} ZIP`, (c) => prof(c).education?.[i]?.zip ?? ''),
    S(`caqh.edu.${i}.degree`, `School ${n(i)} degree`, (c) => prof(c).education?.[i]?.degree ?? ''),
    S(`caqh.edu.${i}.dates`, `School ${n(i)} dates (MM/YYYY to MM/YYYY)`, (c) => {
      const e = prof(c).education?.[i];
      return e ? range(e.start, e.end) : '';
    }),
  ]),
  S('caqh.edu_more', 'More schools than the form has room for (Yes/No)', (c) => yesIf((prof(c).education ?? []).length > 1)),
  // ---- internships, residencies, fellowships ----
  ...Array.from({ length: 7 }, (_, i) => {
    const t = (c: ExtraContext): Partial<PostgradTraining> => prof(c).training?.[i] ?? {};
    return [
      S(`caqh.train.${i}.kind`, `Training ${n(i)} type`, (c) => t(c).kind ?? ''),
      S(`caqh.train.${i}.specialty`, `Training ${n(i)} specialty`, (c) => t(c).specialty ?? ''),
      S(`caqh.train.${i}.institution`, `Training ${n(i)} institution`, (c) => t(c).institution ?? ''),
      S(`caqh.train.${i}.street`, `Training ${n(i)} address`, (c) => street(t(c))),
      S(`caqh.train.${i}.city`, `Training ${n(i)} city`, (c) => t(c).city ?? ''),
      S(`caqh.train.${i}.state`, `Training ${n(i)} state`, (c) => t(c).state ?? ''),
      S(`caqh.train.${i}.zip`, `Training ${n(i)} ZIP`, (c) => t(c).zip ?? ''),
      S(`caqh.train.${i}.dates`, `Training ${n(i)} dates (MM/YYYY to MM/YYYY)`, (c) => range(t(c).start, t(c).end)),
      S(`caqh.train.${i}.completed`, `Training ${n(i)} completed (Yes/No)`, (c) => t(c).completed ?? ''),
      S(`caqh.train.${i}.director`, `Training ${n(i)} program director`, (c) => t(c).director ?? ''),
      S(`caqh.train.${i}.current_director`, `Training ${n(i)} current program director`, (c) => t(c).current_director ?? ''),
    ];
  }).flat(),
  S('caqh.train_more', 'More training than the form has room for (Yes/No)', (c) => yesIf((prof(c).training ?? []).length > 2)),
  // ---- licenses (main first) ----
  ...[0, 1, 2, 3].flatMap((i) => [
    S(`caqh.lic.${i}.type`, `License ${n(i)} type`, (c) => lic(c, i).type ?? ''),
    S(`caqh.lic.${i}.number`, `License ${n(i)} number`, (c) => lic(c, i).number ?? ''),
    S(`caqh.lic.${i}.state`, `License ${n(i)} state`, (c) => lic(c, i).state ?? ''),
    S(`caqh.lic.${i}.issue`, `License ${n(i)} original issue date`, (c) => date(lic(c, i).issue_date)),
    S(`caqh.lic.${i}.exp`, `License ${n(i)} expiration`, (c) => date(lic(c, i).exp_date)),
    S(`caqh.lic.${i}.practicing`, `License ${n(i)} practicing in state (Yes/No)`, (c) => lic(c, i).practicing ?? (lic(c, i).number ? 'Yes' : '')),
  ]),
  S('caqh.dea_have', 'Has DEA (Yes/No)', (c) => prof(c).dea_have || (/^\s*(n\/?a|none|exempt)?\s*$/i.test(c.provider.dea_number) ? '' : 'Yes')),
  S('caqh.dea_number', 'DEA number (blank if none)', (c) => (/^(n\/?a|none)$/i.test(c.provider.dea_number.trim()) ? '' : c.provider.dea_number)),
  S('caqh.dea_issue', 'DEA issue date', (c) => date(prof(c).dea_issue_date)),
  S('caqh.dps_number', 'TX DPS number', (c) => prof(c).dps?.number ?? ''),
  S('caqh.dps_issue', 'TX DPS issue date', (c) => date(prof(c).dps?.issue_date)),
  S('caqh.dps_exp', 'TX DPS expiration', (c) => date(prof(c).dps?.exp_date)),
  S('caqh.cds_number', 'Other CDS number', (c) => prof(c).cds?.number ?? ''),
  S('caqh.cds_state', 'Other CDS state', (c) => prof(c).cds?.state ?? ''),
  S('caqh.cds_issue', 'Other CDS issue date', (c) => date(prof(c).cds?.issue_date)),
  S('caqh.cds_exp', 'Other CDS expiration', (c) => date(prof(c).cds?.exp_date)),
  S('caqh.upin', 'UPIN', (c) => prof(c).upin ?? ''),
  S('caqh.medicare_participating', 'Participating Medicare provider (Yes/No)', (c) => prof(c).medicare_participating || (c.provider.ptan_medicare ? 'Yes' : '')),
  S('caqh.medicare_number', 'Medicare provider number (PTAN)', (c) => c.provider.ptan_medicare || prof(c).medicare_number || ''),
  S('caqh.medicaid_participating', 'Participating Medicaid provider (Yes/No)', (c) => prof(c).medicaid_participating || (c.provider.medicaid_id || c.provider.medicaid_tpi_api ? 'Yes' : '')),
  S('caqh.medicaid_number', 'Medicaid provider number', (c) => c.provider.medicaid_id || c.provider.medicaid_tpi_api || prof(c).medicaid_number || ''),
  S('caqh.ecfmg', 'Has ECFMG (Yes/No)', (c) => prof(c).ecfmg_have ?? ''),
  S('caqh.ecfmg_status', 'ECFMG: Yes / No / N/A (N/A for US or Canada graduates)', (c) => {
    const p = prof(c);
    if (p.ecfmg_have === 'Yes') return 'Yes';
    if (/\b(us|u\.s\.|canad)/i.test(p.graduate_type ?? '')) return 'N/A';
    return p.ecfmg_have ?? '';
  }),
  S('caqh.ecfmg_number', 'ECFMG number', (c) => prof(c).ecfmg_number ?? ''),
  S('caqh.ecfmg_issue', 'ECFMG issue date', (c) => date(prof(c).ecfmg_issue_date)),
  // ---- board ----
  S('caqh.board.initial', 'Board initial certification (MM/YYYY)', (c) => month(prof(c).primary_board?.initial_date)),
  S('caqh.board.recert', 'Board recertification (MM/YYYY)', (c) => month(prof(c).primary_board?.recert_date)),
  S('caqh.board.exp', 'Board expiration (MM/YYYY)', (c) => month(prof(c).primary_board?.exp_date || c.provider.board_cert_exp)),
  ...(['hmo', 'ppo', 'pos'] as const).map((pl) => S(`caqh.dir.${pl}`, `List in ${pl.toUpperCase()} directory (Yes/No)`,
    (c) => prof(c).directory?.[pl] || c.provider.directory_display || '')),
  S('caqh.dir.any', 'List in directory (Yes/No; from provider, else CAQH)', (c) => {
    const d = prof(c).directory;
    return c.provider.directory_display || (d ? (Object.values(d).includes('Yes') ? 'Yes' : Object.values(d).includes('No') ? 'No' : '') : '');
  }),
  S('caqh.board.number', 'Board certificate number', (c) => prof(c).primary_board?.number ?? ''),
  // ---- work history (current first) ----
  ...Array.from({ length: 13 }, (_, i) => [
    S(`caqh.work.${i}.name`, `Job ${n(i)} employer`, (c) => job(c, i).organization ?? ''),
    S(`caqh.work.${i}.dates`, `Job ${n(i)} dates (MM/YYYY to MM/YYYY)`, (c) => (job(c, i).organization ? range(job(c, i).start_date, job(c, i).end_date) : '')),
    S(`caqh.work.${i}.street`, `Job ${n(i)} address`, (c) => street(job(c, i))),
    S(`caqh.work.${i}.city`, `Job ${n(i)} city`, (c) => job(c, i).city ?? ''),
    S(`caqh.work.${i}.state`, `Job ${n(i)} state`, (c) => job(c, i).state ?? ''),
    S(`caqh.work.${i}.zip`, `Job ${n(i)} ZIP`, (c) => job(c, i).zip ?? ''),
    S(`caqh.work.${i}.reason`, `Job ${n(i)} reason for leaving`, (c) => job(c, i).reason_left ?? ''),
  ]).flat(),
  S('caqh.work_more', 'More jobs than the form has room for (Yes/No)', (c) => yesIf((c.provider.work_history ?? []).length > 4)),
  ...[0, 1, 2, 3].flatMap((i) => [
    S(`caqh.gap.${i}.start`, `Gap ${n(i)} start (MM/YYYY)`, (c) => month(prof(c).gaps?.[i]?.start)),
    S(`caqh.gap.${i}.end`, `Gap ${n(i)} end (MM/YYYY)`, (c) => month(prof(c).gaps?.[i]?.end)),
    S(`caqh.gap.${i}.dates`, `Gap ${n(i)} dates (MM/YYYY to MM/YYYY)`, (c) => {
      const g = prof(c).gaps?.[i];
      return g ? range(g.start, g.end) : '';
    }),
    S(`caqh.gap.${i}.why`, `Gap ${n(i)} explanation`, (c) => prof(c).gaps?.[i]?.explanation ?? ''),
  ]),
  // ---- hospitals ----
  S('caqh.hospital_privileges', 'Has hospital privileges (Yes/No)', (c) => prof(c).hospital_admitting || yesIf(prof(c).hospitals ? (prof(c).hospitals ?? []).some((h) => !h.end) : undefined)),
  ...Array.from({ length: 8 }, (_, i) => {
    const h = (c: ExtraContext) => (prof(c).hospitals ?? [])[i];
    return [
      S(`caqh.hosp.${i}.name`, `Hospital ${n(i)} name`, (c) => h(c)?.name ?? ''),
      S(`caqh.hosp.${i}.start`, `Hospital ${n(i)} start (MM/YYYY)`, (c) => month(h(c)?.start)),
      S(`caqh.hosp.${i}.dates`, `Hospital ${n(i)} dates`, (c) => (h(c) ? range(h(c)!.start, h(c)!.end) : '')),
      S(`caqh.hosp.${i}.street`, `Hospital ${n(i)} address`, (c) => street(h(c))),
      S(`caqh.hosp.${i}.city`, `Hospital ${n(i)} city`, (c) => h(c)?.city ?? ''),
      S(`caqh.hosp.${i}.state`, `Hospital ${n(i)} state`, (c) => h(c)?.state ?? ''),
      S(`caqh.hosp.${i}.zip`, `Hospital ${n(i)} ZIP`, (c) => h(c)?.zip ?? ''),
      S(`caqh.hosp.${i}.privileges`, `Hospital ${n(i)} privilege type`, (c) => h(c)?.privileges ?? ''),
    ];
  }).flat(),
  // ---- references ----
  ...[0, 1, 2].flatMap((i) => [
    S(`caqh.ref.${i}.name`, `Reference ${n(i)} name / title`, (c) => {
      const r = prof(c).references?.[i];
      return r ? [r.name, r.title].filter(Boolean).join(', ') : '';
    }),
    S(`caqh.ref.${i}.street`, `Reference ${n(i)} address`, (c) => street(prof(c).references?.[i])),
    S(`caqh.ref.${i}.city`, `Reference ${n(i)} city`, (c) => prof(c).references?.[i]?.city ?? ''),
    S(`caqh.ref.${i}.state`, `Reference ${n(i)} state`, (c) => prof(c).references?.[i]?.state ?? ''),
    S(`caqh.ref.${i}.zip`, `Reference ${n(i)} ZIP`, (c) => prof(c).references?.[i]?.zip ?? ''),
    S(`caqh.ref.${i}.phone`, `Reference ${n(i)} phone`, (c) => prof(c).references?.[i]?.phone ?? ''),
    S(`caqh.ref.${i}.fax`, `Reference ${n(i)} fax`, (c) => prof(c).references?.[i]?.fax ?? ''),
    S(`caqh.ref.${i}.email`, `Reference ${n(i)} email`, (c) => prof(c).references?.[i]?.email ?? ''),
  ]),
  // ---- malpractice: 0 = latest policy, 1 = the one before ----
  ...[0, 1].flatMap((i) => [
    S(`caqh.ins.${i}.carrier`, `Malpractice ${i ? 'previous' : 'current'} carrier`, (c) => pol(c, i).carrier ?? ''),
    S(`caqh.ins.${i}.self_insured`, `Malpractice ${i ? 'previous' : 'current'} self-insured (Yes/No)`, (c) => pol(c, i).self_insured ?? ''),
    S(`caqh.ins.${i}.street`, `Malpractice ${i ? 'previous' : 'current'} carrier address`, (c) => street(pol(c, i))),
    S(`caqh.ins.${i}.city`, `Malpractice ${i ? 'previous' : 'current'} carrier city`, (c) => pol(c, i).city ?? ''),
    S(`caqh.ins.${i}.state`, `Malpractice ${i ? 'previous' : 'current'} carrier state`, (c) => pol(c, i).state ?? ''),
    S(`caqh.ins.${i}.zip`, `Malpractice ${i ? 'previous' : 'current'} carrier ZIP`, (c) => pol(c, i).zip ?? ''),
    S(`caqh.ins.${i}.phone`, `Malpractice ${i ? 'previous' : 'current'} carrier phone`, (c) => pol(c, i).phone ?? ''),
    S(`caqh.ins.${i}.policy`, `Malpractice ${i ? 'previous' : 'current'} policy number`, (c) => pol(c, i).policy_no ?? ''),
    S(`caqh.ins.${i}.effective`, `Malpractice ${i ? 'previous' : 'current'} effective date`, (c) => date(pol(c, i).effective_date)),
    S(`caqh.ins.${i}.exp`, `Malpractice ${i ? 'previous' : 'current'} expiration`, (c) => date(pol(c, i).exp_date)),
    S(`caqh.ins.${i}.per_claim`, `Malpractice ${i ? 'previous' : 'current'} per occurrence`, (c) => money(pol(c, i).per_claim)),
    S(`caqh.ins.${i}.aggregate`, `Malpractice ${i ? 'previous' : 'current'} aggregate`, (c) => money(pol(c, i).aggregate)),
    S(`caqh.ins.${i}.individual`, `Malpractice ${i ? 'previous' : 'current'} individual coverage (Yes/No)`, (c) => pol(c, i).individual ?? ''),
  ]),
  // ---- disclosure answers 1..23 ----
  ...Array.from({ length: 23 }, (_, i) => S(`caqh.q.${i + 1}`, `Disclosure question ${i + 1} (Yes/No)`, (c) => answerFor(prof(c), String(i + 1)))),
  S('caqh.q.any_yes', 'Any disclosure answered Yes', (c) => yesIf(QUESTION_NOS.some((no) => answerFor(prof(c), no) === 'Yes'))),
  S('caqh.why.all', 'Explanations of Yes answers (all)', (c) => explained(prof(c)).map((x) => `${x.no}: ${x.note}`).join(' ')),
  ...Array.from({ length: EXPLAIN_LINES }, (_, i) => [
    S(`caqh.why.${i}.no`, `Explanation line ${i + 1}: question number`, (c) => explainLines(prof(c))[i]?.no ?? ''),
    S(`caqh.why.${i}.text`, `Explanation line ${i + 1}: text`, (c) => explainLines(prof(c))[i]?.text ?? ''),
  ]).flat(),
  // ---- the chosen location, with CAQH practice-location details ----
  S('location.directory_name', 'Practice name for directory (DBA, else site, else group)', (c) => c.location ? c.location.dba_name || c.location.service_location_name || c.location.group_name : '', 'Location'),
  S('location.service_street', 'Service address (street + suite)', (c) => (c.location ? join(c.location.service_address_1, c.location.service_address_2) : ''), 'Location'),
  S('location.practicing_here', 'Practicing at this location (Yes/No)', (c) => c.caqhLocation?.details?.practicing_here || (c.assignment ? (/^(active|current)?$/i.test(c.assignment.location_status.trim()) ? 'Yes' : '') : ''), 'Location'),
  S('location.accepting_new', 'Accepting new patients (Yes/No)', (c) => c.assignment?.accepting_new_patients || c.caqhLocation?.details?.accepting_new_patients || '', 'Location'),
  S('location.ada', 'Handicapped accessible (Yes/No)', (c) => c.location?.handicap_accessible || c.caqhLocation?.details?.handicap_accessible || (c.location ? 'Yes' : ''), 'Location'),
  S('location.phone_coverage', '24/7 phone coverage type', (c) => c.caqhLocation?.details?.phone_coverage_type ?? '', 'Location'),
  S('location.check_payable_to', 'Check payable to', (c) => c.caqhLocation?.details?.check_payable_to || c.location?.group_name || '', 'Location'),
  S('location.billing_company', 'Billing company / contact name', (c) => c.caqhLocation?.details?.billing?.name ?? '', 'Location'),
  S('location.billing_street', 'Billing address (street)', (c) => c.location?.billing_address_1 ?? '', 'Location'),
  ...(['cred', 'contracting'] as const).flatMap((who) => (['name', 'title', 'street', 'city', 'state', 'zip', 'phone', 'fax', 'email'] as const).map((f) =>
    S(`location.${who}.${f}`, `${who === 'cred' ? 'Credentialing' : 'Contracting (= credentialing)'} contact ${f}`, (c) => {
      const x = credContact(c);
      if (!x) return '';
      return f === 'street' ? street(x) : x[f] ?? '';
    }, 'Location'))),
  ...[0, 1, 2].flatMap((i) => {
    const h = (c: ExtraContext) => (c.provider.hospital_privileges ?? [])[i];
    const t = (c: ExtraContext) => {
      const list = [...(c.provider.taxonomies ?? [])].sort((a, b) => Number(b.primary) - Number(a.primary));
      return list[i];
    };
    return [
      S(`provider.hosp.${i}.name`, `Hospital privileges ${n(i)} name`, (c) => h(c)?.hospital_name ?? '', 'Provider'),
      S(`provider.hosp.${i}.npi`, `Hospital privileges ${n(i)} NPI`, (c) => h(c)?.hospital_npi ?? '', 'Provider'),
      S(`provider.hosp.${i}.ein`, `Hospital privileges ${n(i)} EIN`, (c) => digitsOnly(h(c)?.hospital_ein ?? ''), 'Provider'),
      S(`provider.hosp.${i}.address`, `Hospital privileges ${n(i)} address`, (c) => h(c)?.hospital_address ?? '', 'Provider'),
      S(`provider.tax.${i}.code`, `Taxonomy ${n(i)} code (primary first)`, (c) => t(c)?.code ?? '', 'Provider'),
      S(`provider.tax.${i}.desc`, `Taxonomy ${n(i)} description`, (c) => t(c)?.desc ?? '', 'Provider'),
      S(`provider.tax.${i}.state`, `Taxonomy ${n(i)} state`, (c) => t(c)?.state ?? '', 'Provider'),
      S(`provider.tax.${i}.license`, `Taxonomy ${n(i)} license`, (c) => t(c)?.license ?? '', 'Provider'),
    ];
  }),
  S('provider.status', 'Provider status (Active / Terminated)', (c) => c.provider.status ?? 'Active', 'Provider'),
  S('provider.termination_date', 'Provider termination date', (c) => date(c.provider.termination_date), 'Provider'),
  S('location.schedule', 'Location schedule (open days and hours)', (c) => formatSchedule(c.location?.schedule), 'Location'),
  S('location.office_hours', 'Office hours (provider at location, else location schedule, else CAQH)', (c) => officeHours(c), 'Location'),
  ...[0, 1, 2].flatMap((i) => {
    const o = (c: ExtraContext) => (c.location?.ownership_interests ?? [])[i];
    const n = `Owner ${i + 1}`;
    return [
      S(`location.owner.${i}.name`, `${n} full name`, (c) => o(c)?.full_name ?? '', 'Location'),
      S(`location.owner.${i}.address`, `${n} address`, (c) => o(c)?.address ?? '', 'Location'),
      S(`location.owner.${i}.pct`, `${n} ownership %`, (c) => o(c)?.ownership_pct ?? '', 'Location'),
      S(`location.owner.${i}.type`, `${n} interest type`, (c) => o(c)?.interest_type ?? '', 'Location'),
      S(`location.owner.${i}.relationship`, `${n} relationship`, (c) => o(c)?.relationship ?? '', 'Location'),
      S(`location.owner.${i}.ssn_masked`, `${n} SSN (masked ***-**-1234)`, (c) => maskSsn(o(c)?.ssn_last4 ?? ''), 'Location'),
    ];
  }),
  ...DAY.flatMap((d, i) => (['morning', 'afternoon', 'evening', 'hours', 'closed'] as const).map((part) =>
    S(`location.hours.${i}.${part}`, `${d} ${part === 'closed' ? 'no office hours (Yes/No)' : part === 'hours' ? 'number of hours' : part}`, (c) => slot(hoursOf(c), i, part), 'Location'))),
];

function money(s?: string): string {
  const v = (s ?? '').replace(/[$,\s]/g, '');
  return /^\d+(\.\d+)?$/.test(v) ? `$${Number(v).toLocaleString('en-US')}` : s ?? '';
}

export const EXTRA_BY_KEY = new Map(EXTRA_SOURCES.map((s) => [s.key, s]));
