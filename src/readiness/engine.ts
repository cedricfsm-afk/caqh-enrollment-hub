import { GROUP_DOC_TYPES, type DocItem, type Enrollment, type Location, type Payer, type Provider } from '../model/types';
import { fmtDate, todayIso } from '../model/dates';
import { hygieneFindings, monthIndex } from './hygiene';
import { finalize, type Finding, type Readiness } from './types';

export interface ReadinessOptions {
  /** YYYY-MM-DD; defaults to the local date. Tests pass a fixed day. */
  today?: string;
  enrollment?: Enrollment;
  /** Extra findings computed across the batch, e.g. duplicate checks. */
  extra?: Finding[];
}

/** Seeded payer ids for each rule set. Custom payers get global rules only (design §11). */
export const TX_MEDICAID_PAYERS = new Set(['tmhp', 'superior', 'molina', 'amerigroup']);
export const TRICARE_PAYERS = new Set(['triwest', 'tricare']);

/** Whole days from `today` to `iso` (negative = in the past). */
export function daysUntil(iso: string, today: string): number {
  const ms = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((ms(iso) - ms(today)) / 86_400_000);
}
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const blank = (s: string | undefined) => !String(s ?? '').trim();
const deaApplies = (p: Provider) => !blank(p.dea_number) && !/^(exempt|n\/?a)$/i.test(p.dea_number.trim());

const B = (rule: string, message: string, fix: string): Finding => ({ severity: 'BLOCKER', rule, message, fix });
const W = (rule: string, message: string, fix: string): Finding => ({ severity: 'WARN', rule, message, fix });
const MD = (doc: string, where: string): Finding => ({
  severity: 'MISSING_DOC', rule: `doc.${doc}`, message: `${doc} is not on file.`, fix: `Tick ${doc} in ${where} once you have it.`,
});

function docOnFile(docs: DocItem[], type: string, today: string): 'ok' | 'missing' | 'expired' {
  const d = docs.find((x) => x.doc_type === type);
  if (!d?.file_present) return 'missing';
  return d.expires_on && d.expires_on < today ? 'expired' : 'ok';
}
const isGroupDoc = (t: string) => (GROUP_DOC_TYPES as readonly string[]).includes(t);
const docsFor = (t: string, p: Provider, l: Location) => (isGroupDoc(t) ? l.documents : p.documents);
const whereFor = (t: string) => (isGroupDoc(t) ? 'the location\'s group documents' : 'Provider documents');

/** MISSING_DOC finding when a document is absent or past its own expiration date. */
function needDoc(type: string, p: Provider, l: Location, today: string): Finding[] {
  const s = docOnFile(docsFor(type, p, l), type, today);
  if (s === 'ok') return [];
  const f = MD(type, whereFor(type));
  return [s === 'expired' ? { ...f, message: `${type} on file has expired.`, fix: `Get a current ${type} and update its expiration date.` } : f];
}

/** Gaps over 6 full months between jobs (or since the last job) with no explanation on either side. */
export function workGaps(p: Provider, today: string): Array<{ from: string; to: string; months: number }> {
  const now = monthIndex(today)!;
  const items = p.work_history
    .map((w) => ({ w, s: monthIndex(w.start_date), e: w.end_date.trim().toLowerCase() === 'present' ? now : monthIndex(w.end_date) }))
    .filter((x): x is { w: typeof x.w; s: number; e: number } => x.s !== null && x.e !== null)
    .sort((a, b) => a.s - b.s);
  const out: Array<{ from: string; to: string; months: number }> = [];
  const ym = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
  let maxEnd = -Infinity;
  let last: (typeof items)[number] | null = null;
  for (const x of items) {
    if (last && x.s - maxEnd - 1 > 6 && blank(x.w.gap_explanation) && blank(last.w.gap_explanation)) {
      out.push({ from: ym(maxEnd), to: ym(x.s), months: x.s - maxEnd - 1 });
    }
    if (x.e >= maxEnd) { maxEnd = x.e; last = x; }
  }
  if (last && now - maxEnd > 6 && blank(last.w.gap_explanation)) out.push({ from: ym(maxEnd), to: 'today', months: now - maxEnd });
  return out;
}

export function globalFindings(p: Provider, today: string): Finding[] {
  const out: Finding[] = [];
  // License: expired or ≤ 30 days → BLOCKER; 31–60 → WARN.
  if (!isDate(p.primary_license_exp)) {
    out.push(B('license.exp.blank', 'License expiration date is blank.', 'Enter it in TX license & DEA.'));
  } else {
    const d = daysUntil(p.primary_license_exp, today);
    if (d < 0) out.push(B('license.exp.expired', `License expired ${fmtDate(p.primary_license_exp)}.`, 'Renew the license, then update the expiration date.'));
    else if (d <= 30) out.push(B('license.exp.30', `License expires in ${d} days (${fmtDate(p.primary_license_exp)}).`, 'Renew before submitting; payers reject licenses this close to expiring.'));
    else if (d <= 60) out.push(W('license.exp.60', `License expires in ${d} days (${fmtDate(p.primary_license_exp)}).`, 'Start the renewal now.'));
  }
  // DEA and malpractice: expired → BLOCKER; ≤ 30 days → WARN.
  const exp = (key: string, label: string, iso: string) => {
    if (!isDate(iso)) { out.push(W(`${key}.blank`, `${label} expiration date is blank.`, `Enter the ${label} expiration date.`)); return; }
    const d = daysUntil(iso, today);
    if (d < 0) out.push(B(`${key}.expired`, `${label} expired ${fmtDate(iso)}.`, `Renew the ${label}, then update the date.`));
    else if (d <= 30) out.push(W(`${key}.30`, `${label} expires in ${d} days (${fmtDate(iso)}).`, `Renew the ${label} soon.`));
  };
  if (deaApplies(p)) exp('dea.exp', 'DEA', p.dea_exp);
  exp('malpractice.exp', 'Malpractice', p.malpractice_exp);
  // CAQH attestation older than 120 days.
  if (!isDate(p.caqh_last_attest_date)) out.push(W('caqh.attest.blank', 'CAQH last attestation date is blank.', 'Enter it in IDs & CAQH.'));
  else if (-daysUntil(p.caqh_last_attest_date, today) > 120) {
    out.push(W('caqh.attest.120', `CAQH last attested ${-daysUntil(p.caqh_last_attest_date, today)} days ago.`, 'Re-attest in CAQH ProView, then update the date.'));
  }
  for (const g of workGaps(p, today)) {
    out.push(B(`work.gap.${g.from}`, `Work history gap of ${g.months} months (${g.from} → ${g.to}) with no explanation.`, 'Add a gap explanation in Work history.'));
  }
  return out;
}

function txMedicaid(p: Provider, l: Location, today: string): Finding[] {
  const out: Finding[] = [];
  for (const t of ['IRS CP-575/147C', 'W-9', '5%+ Ownership Disclosure']) {
    if (docOnFile(l.documents, t, today) !== 'ok') out.push(B(`doc.${t}`, `${t} is missing or expired (required by Texas Medicaid).`, `Tick ${t} in the location's group documents.`));
  }
  if (p.dea_tx_address_match === 'No') out.push(B('dea.tx.address', 'DEA address does not match the TX practice address.', 'Update the DEA registration address, then set the match to Yes.'));
  out.push(...needDoc('EFT / Voided Check', p, l, today));
  return out;
}

function medicare(p: Provider, l: Location, today: string, e?: Enrollment): Finding[] {
  const out: Finding[] = [];
  const req: Array<[string, string, string]> = [
    [p.individual_npi, 'Individual NPI', 'IDs & CAQH'], [p.dob, 'Date of birth', 'Identity'],
    [l.group_npi, 'Group NPI', 'the location'], [l.ein_tin, 'EIN / TIN', 'the location'],
  ];
  for (const [v, label, where] of req) if (blank(v)) out.push(B(`medicare.${label}`, `${label} is blank (required by PECOS).`, `Enter it in ${where}.`));
  if (blank(p.adverse_action_disclosed)) out.push(B('medicare.adverse', 'Adverse action question is unanswered.', 'Answer Yes or No in the provider record.'));
  if ((e?.enrollment_action === 'Reassignment' || p.reassignment_855r === 'Yes') && blank(p.ptan_medicare)) {
    out.push(W('medicare.ptan', 'PTAN is blank on a reassignment.', 'Enter the PTAN, or use the CMS-855I / PECOS workflow to get one first.'));
  }
  out.push(...needDoc('OIG/SAM Check', p, l, today), ...needDoc('EFT / Voided Check', p, l, today));
  return out;
}

function tricare(p: Provider, l: Location, today: string): Finding[] {
  const out: Finding[] = [];
  const coi = docOnFile(p.documents, 'Malpractice COI', today);
  if (coi !== 'ok' || (isDate(p.malpractice_exp) && p.malpractice_exp < today)) {
    out.push(B('doc.Malpractice COI', 'Malpractice COI is missing or expired (required by TriWest / TRICARE).', 'Get a current COI and tick it in Provider documents.'));
  }
  for (const t of ['CV', 'State CSR', 'Board Cert', 'Signed Attestation']) out.push(...needDoc(t, p, l, today));
  return out;
}

function wellmed(p: Provider, l: Location, today: string): Finding[] {
  const out: Finding[] = [];
  if (p.pecos_enrolled !== 'Yes') out.push(B('wellmed.pecos', 'Provider is not enrolled in PECOS (WellMed requires it).', 'Finish Medicare / PECOS enrollment first, then set PECOS enrolled to Yes.'));
  if (blank(p.pcp_or_specialist)) out.push(W('wellmed.pcp', 'PCP or specialist is blank.', 'Set it in IDs & CAQH.'));
  if (isDate(p.caqh_last_attest_date) && -daysUntil(p.caqh_last_attest_date, today) > 90) {
    out.push(W('wellmed.attest.90', `CAQH last attested ${-daysUntil(p.caqh_last_attest_date, today)} days ago (WellMed wants ≤ 90).`, 'Re-attest in CAQH ProView.'));
  }
  for (const t of ['W-9', 'Malpractice COI', 'State License', 'OIG/SAM Check']) out.push(...needDoc(t, p, l, today));
  return out;
}

/** Pre-submission readiness for one provider × location × payer. */
export function evaluateReadiness(provider: Provider, location: Location, payer: Payer, opts: ReadinessOptions = {}): Readiness {
  const today = opts.today ?? todayIso();
  const f: Finding[] = [...hygieneFindings(provider, location, today), ...globalFindings(provider, today)];
  if (!payer.is_custom) {
    if (TX_MEDICAID_PAYERS.has(payer.payer_id)) f.push(...txMedicaid(provider, location, today));
    if (payer.payer_id === 'medicare') f.push(...medicare(provider, location, today, opts.enrollment));
    if (TRICARE_PAYERS.has(payer.payer_id)) f.push(...tricare(provider, location, today));
    if (payer.payer_id === 'wellmed') f.push(...wellmed(provider, location, today));
  }
  f.push(...(opts.extra ?? []));
  return finalize(f);
}
