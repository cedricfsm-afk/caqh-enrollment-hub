import { todayIso } from '../../../core/model/dates';
import type { CaqhAddress, CaqhContact, CaqhLocationDetails, CaqhProfile, CaqhPracticeLocation, Confidence, MalpracticePolicy, Provider, ProviderLicense, WorkHistoryItem, YesNo } from '../../../core/model/types';
import {
  CAQH_FIELD_MAP, PROVIEW_HEADER, PROVIEW_LABELS as L, PROVIEW_SECTIONS, type ProviewSection,
} from './caqh-field-map';
import type { TextCell, TextLine } from '../../../files/extract';
import type { ParseResult } from './parse-caqh';

/** A label with the value printed to its right (blank when none). */
export interface Pair { label: string; value: string }
type Entry = { kind: 'section'; key: ProviewSection | 'other' } | { kind: 'head'; text: string } | ({ kind: 'pair' } & Pair);

interface Cell extends TextCell { y: number }
interface Block { x: number; y: number; lastY: number; text: string }

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const endsLabel = (s: string) => /[:?]\s*$/.test(s);
const sectionOf = (text: string): ProviewSection | null =>
  (Object.entries(PROVIEW_SECTIONS) as Array<[ProviewSection, string[]]>)
    .find(([, names]) => names.some((n) => key(n) === key(text)))?.[0] ?? null;

/** True when the text looks like a ProView print (bold labels + its upper-case section titles). */
export function isProview(lines: TextLine[]): boolean {
  const hits = new Set(lines.map((l) => sectionOf(l.text)).filter(Boolean));
  return hits.size >= 3 && lines.some((l) => l.cells?.length);
}

/** The label font is the one most cells ending in ":" use. */
function labelFont(lines: TextLine[]): string {
  const n = new Map<string, number>();
  for (const c of lines.flatMap((l) => l.cells ?? [])) if (endsLabel(c.text)) n.set(c.font, (n.get(c.font) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

const isHeaderLine = (l: TextLine) => /Provider CAQH ID\s*:/i.test(l.text) || /^\d{1,2}\/\d{1,2}\/\d{2},\s*\d{1,2}:\d{2}\s*[AP]M\b/i.test(l.text);
const isFooterLine = (l: TextLine) => (l.cells ?? []).every((c) => /^(about:blank|\d+\/\d+|https?:\S+)$/.test(c.text));

/** Merge a cell with the lines wrapped under it in the same column. */
function wrap(cells: Cell[], canContinue: (from: Block, next: Cell) => boolean): Block[] {
  const used = new Set<Cell>();
  const out: Block[] = [];
  for (const c of cells) {
    if (used.has(c)) continue;
    used.add(c);
    const b: Block = { x: c.x, y: c.y, lastY: c.y, text: c.text };
    for (;;) {
      const next = cells.find((n) => !used.has(n) && Math.abs(n.x - b.x) <= 2 && n.y < b.lastY - 3 && n.y >= b.lastY - 11);
      if (!next || !canContinue(b, next)) break;
      used.add(next);
      b.text = `${b.text} ${next.text}`;
      b.lastY = next.y;
    }
    out.push(b);
  }
  return out;
}

function pageEntries(lines: TextLine[], lf: string): Array<{ y: number; x: number; e: Entry }> {
  const body = lines.filter((l, i) => !(i === 0 && isHeaderLine(l)) && !(i === lines.length - 1 && isFooterLine(l)) && !isHeaderLine(l));
  const cells: Cell[] = body.flatMap((l) => (l.cells ?? []).map((c) => ({ ...c, y: l.y })));
  const labelCells = cells.filter((c) => c.font === lf);
  const valueCells = cells.filter((c) => c.font !== lf);
  const labels = wrap(labelCells, (b) => !endsLabel(b.text));
  // A value (a cell right of a label) wraps onto the next line only when no new label row starts there.
  const leftLabel = (y: number, x: number) => labelCells.some((l) => Math.abs(l.y - y) <= 2 && l.x < x);
  const values = wrap(valueCells, (b, n) => leftLabel(b.y, b.x) && !leftLabel(n.y, n.x));
  const used = new Set<Block>();
  const out: Array<{ y: number; x: number; e: Entry }> = [];
  for (const lb of labels) {
    const nextLabelX = Math.min(...labels.filter((o) => Math.abs(o.y - lb.y) <= 2 && o.x > lb.x).map((o) => o.x), Infinity);
    const vs = values.filter((v) => !used.has(v) && Math.abs(v.y - lb.y) <= 2 && v.x > lb.x && v.x < nextLabelX).sort((a, b) => a.x - b.x);
    vs.forEach((v) => used.add(v));
    const label = lb.text.replace(/\s*[:]\s*$/, '').replace(/\s+/g, ' ').trim();
    out.push({ y: lb.y, x: lb.x, e: { kind: 'pair', label, value: vs.map((v) => v.text).join(' ').replace(/\s+/g, ' ').trim() } });
  }
  for (const v of values) {
    if (used.has(v)) continue;
    const s = v.text.trim();
    const sec = sectionOf(s);
    const e: Entry = sec ? { kind: 'section', key: sec }
      : /^[A-Z][A-Z &/,()-]{5,}$/.test(s) && v.x < 60 ? { kind: 'section', key: 'other' }
      : { kind: 'head', text: s };
    out.push({ y: v.y, x: v.x, e });
  }
  return out.sort((a, b) => b.y - a.y || a.x - b.x);
}

/** The ProView print as an ordered stream of sections, headings and label/value pairs. */
export function proviewEntries(lines: TextLine[]): Entry[] {
  const lf = labelFont(lines);
  const pages = [...new Set(lines.map((l) => l.page))].sort((a, b) => a - b);
  return pages.flatMap((p) => pageEntries(lines.filter((l) => l.page === p), lf).map((x) => x.e));
}

function bySection(entries: Entry[]): Map<ProviewSection | 'other', Entry[]> {
  const out = new Map<ProviewSection | 'other', Entry[]>();
  let cur: ProviewSection | 'other' = 'other';
  for (const e of entries) {
    if (e.kind === 'section') cur = e.key;
    else out.set(cur, [...(out.get(cur) ?? []), e]);
  }
  return out;
}

const pairsOf = (es: Entry[] = []): Pair[] => es.filter((e): e is { kind: 'pair' } & Pair => e.kind === 'pair');
const is = (p: Pair, labels: string[]) => labels.some((l) => key(l) === key(p.label));
const idx = (ps: Pair[], labels: string[], from = 0) => ps.findIndex((p, i) => i >= from && is(p, labels));
/** Value of the first matching label, or undefined when the label is absent. */
const get = (ps: Pair[], labels: string[], from = 0): string | undefined => {
  const i = idx(ps, labels, from);
  return i < 0 ? undefined : ps[i].value;
};
/** Split pairs into blocks, each starting at a label from `start`. */
function blocks(ps: Pair[], start: string[]): Pair[][] {
  const out: Pair[][] = [];
  for (const p of ps) {
    if (is(p, start)) out.push([]);
    out.at(-1)?.push(p);
  }
  return out;
}
export const yes = (s?: string) => /^y/i.test(s ?? '');
const money = (s: string) => s.replace(/[$,\s]/g, '').replace(/\.00$/, '');
export const year = (s?: string) => (s ?? '').match(/(\d{4})\s*$/)?.[1] ?? s;

export const iso = (s?: string) => {
  const m = (s ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : (s ?? '').trim();
};

/** The state most of the CAQH practice locations are in; the first listed wins a tie. '' when none is given. */
export function homeState(locations: CaqhPracticeLocation[]): string {
  const states = locations.map((l) => l.state.trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s));
  const count = (s: string) => states.filter((x) => x === s).length;
  return states.reduce((best, s) => (count(s) > count(best) ? s : best), states[0] ?? '');
}

/**
 * Every active license, main one first. Active = status not inactive/expired, and
 * not past its expiration date. Main = the state they practice in, not an RN/LVN base license, practicing there.
 */
export function activeLicenses(all: ProviderLicense[], today: string, home = ''): ProviderLicense[] {
  const active = all.filter((lic) => lic.number && !L.inactiveStatus.test(lic.status)
    && !(/^\d{4}-\d{2}-\d{2}$/.test(lic.exp_date) && lic.exp_date < today));
  const score = (lic: ProviderLicense) =>
    (home && lic.state === home ? 8 : 0) + (/^(RN|LVN|LPN)$/i.test(lic.type) ? 0 : 4) + (lic.practicing === 'Yes' ? 2 : 0) + (/^active$/i.test(lic.status) ? 1 : 0);
  return active.sort((a, b) => score(b) - score(a));
}

function parseLicenses(ps: Pair[]): ProviderLicense[] {
  const end = idx(ps, L.deaHave);
  return blocks(end < 0 ? ps : ps.slice(0, end), L.licenseState).map((b) => ({
    state: (get(b, L.licenseState) ?? '').toUpperCase(), number: get(b, L.licenseNumber) ?? '',
    type: get(b, L.licenseType) ?? '', status: get(b, L.licenseStatus) ?? '',
    issue_date: iso(get(b, L.licenseIssue)), exp_date: iso(get(b, L.licenseExp)),
    practicing: yn(get(b, L.licensePractice)),
  }));
}

/** Latest policy (by current expiration date), then the one before it. */
export const latestPolicies = (all: MalpracticePolicy[]): MalpracticePolicy[] => [...all]
  .sort((a, b) => b.exp_date.localeCompare(a.exp_date) || b.effective_date.localeCompare(a.effective_date))
  .slice(0, 2)
  .map((m) => ({ ...m, per_claim: money(m.per_claim), aggregate: money(m.aggregate) }));

function parsePolicies(ins: Pair[]): MalpracticePolicy[] {
  return blocks(ins, L.policyNumber)
    .map((b) => ({
      carrier: get(b, L.carrier) ?? '', policy_no: get(b, L.policyNumber) ?? '',
      per_claim: get(b, L.perClaim) ?? '', aggregate: get(b, L.aggregate) ?? '',
      effective_date: iso(get(b, L.policyEffective)), exp_date: iso(get(b, L.policyExp)),
      original_effective_date: iso(get(b, ['Original Effective Date'])),
      address_1: get(b, L.locStreet1) ?? '', address_2: get(b, L.locStreet2) ?? '', city: get(b, L.locCity) ?? '',
      state: (get(b, L.locState) ?? '').toUpperCase(), zip: get(b, L.locZip) ?? '', phone: get(b, ['Phone Number']) ?? '',
      coverage_type: get(b, ['Type of coverage']) ?? '', individual: yn(get(b, ['Individual Coverage'])),
      self_insured: yn(get(b, ['Self-Insured?', 'Self-Insured'])),
    }));
}

/** MM/YYYY (or MM/DD/YYYY) to YYYY-MM. */
export const ym = (s?: string) => {
  const m = (s ?? '').trim().match(/^(\d{1,2})\/(?:\d{1,2}\/)?(\d{4})$/);
  return m ? `${m[2]}-${m[1].padStart(2, '0')}` : (s ?? '').trim();
};

/**
 * Jobs from WORK HISTORY INFORMATION, in CAQH order. Each "Employment Gap Record"
 * explanation goes on the job that ended last before the gap (else the job after it).
 */
function parseWork(es: Entry[] = []): Array<Omit<WorkHistoryItem, 'id'>> {
  // Sub-headings can print in either font, so match them as headings or as labels.
  const at = (labels: string[]) => es.findIndex((e) => labels.map(key).includes(key(e.kind === 'head' ? e.text : e.kind === 'pair' ? e.label : '')));
  const stop = at(L.workEnd);
  const gi = at(L.gapStart);
  const g = gi >= 0 && (stop < 0 || gi < stop) ? gi : -1;
  const jobPairs = pairsOf(es.slice(0, g >= 0 ? g : stop >= 0 ? stop : es.length));
  const gapPairs = g < 0 ? [] : pairsOf(es.slice(g + 1, stop > g ? stop : es.length));
  const jobs = blocks(jobPairs, L.jobName).map((b) => ({
    organization: b[0].value,
    role: get(b, L.jobDept) ?? '',
    start_date: ym(get(b, L.jobStart)),
    end_date: yes(get(b, L.jobCurrent)) ? 'Present' : ym(get(b, L.jobEnd)),
    gap_explanation: '',
    address_1: get(b, L.locStreet1) ?? '', address_2: get(b, L.locStreet2) ?? '', city: get(b, L.locCity) ?? '',
    state: (get(b, L.locState) ?? '').toUpperCase(), zip: get(b, L.locZip) ?? '',
    phone: get(b, ['Phone Number']) ?? '', fax: get(b, ['Fax Number']) ?? '', reason_left: get(b, L.jobLeftWhy) ?? '',
  }));
  // Gap records repeat Start Date / End Date / Gap Explanation.
  return attachGaps(jobs, blocks(gapPairs, L.jobStart).map((gp) => ({
    start: ym(get(gp, L.jobStart)), end: ym(get(gp, L.jobEnd)), explanation: get(gp, L.gapExplain) ?? '',
  })));
}

/** Put each gap explanation on the job that ended last before the gap (else the job after it). Changes and returns `jobs`. */
export function attachGaps(jobs: Array<Omit<WorkHistoryItem, 'id'>>, gaps: CaqhProfile['gaps']): Array<Omit<WorkHistoryItem, 'id'>> {
  if (jobs.length) {
    for (const { start: from, end: to, explanation: why } of gaps) {
      if (!why) continue;
      const before = jobs.filter((j) => j.end_date !== 'Present' && j.end_date <= from).sort((x, y) => y.end_date.localeCompare(x.end_date))[0];
      const after = jobs.filter((j) => j.start_date >= to).sort((x, y) => x.start_date.localeCompare(y.start_date))[0];
      const job = before ?? after ?? jobs[0];
      const note = `${why} (gap ${from} to ${to})`;
      job.gap_explanation = job.gap_explanation ? `${job.gap_explanation}; ${note}` : note;
    }
  }
  return jobs;
}

/** Sub-headings inside one practice location, in print order. */
const LOC_SUBS = [
  'Mailing Address', 'Phone Numbers', 'Phone Coverage', 'Tax Information', 'Network Denial', 'Office Hours', 'Patients',
  'Colleagues', 'Covering Colleagues', 'Mid-Level Practitioners', 'Office Manager or Business Staff Contact',
  'Credentialing Contact', 'Billing Contact', 'Payment and Remittance', 'Practice Limitations and Patient Populations',
  'Accessibility', 'Telehealth', 'Services', 'Certifications',
].map(key);
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIME = /^(\d{1,2}:\d{2}\s*[AP]M|none|closed)$/i;
export const yn = (s?: string): YesNo => (s === undefined || !s.trim() ? '' : yes(s) ? 'Yes' : /^n/i.test(s) ? 'No' : '');

/** Text of a heading-like entry: a heading, or a label with no value. */
const headText = (e: Entry) => key(e.kind === 'head' ? e.text : e.kind === 'pair' && !e.value ? e.label : '');

/** The entries under one sub-heading (up to the next sub-heading). */
function sub(es: Entry[], name: string): Entry[] {
  const k = key(name);
  const i = es.findIndex((e) => headText(e) === k);
  if (i < 0) return [];
  const j = es.findIndex((e, n) => n > i && LOC_SUBS.includes(headText(e)) && headText(e) !== k);
  return es.slice(i + 1, j < 0 ? es.length : j);
}

function address(ps: Pair[], street1: string[], street2: string[]): CaqhAddress | null {
  const a = {
    address_1: get(ps, street1) ?? '', address_2: get(ps, street2) ?? '', city: get(ps, L.locCity) ?? '',
    state: (get(ps, L.locState) ?? '').toUpperCase(), zip: get(ps, L.locZip) ?? '',
  };
  return a.address_1 || a.city ? a : null;
}
const person = (ps: Pair[]) => [get(ps, ['First Name']), get(ps, ['Middle Name']), get(ps, ['Last Name']), get(ps, ['Suffix'])]
  .filter(Boolean).join(' ');

/** "Mon 8:00 AM-5:00 PM; Tue ..." from the Office Hours rows. The start time can print on the line under the day. */
function hours(es: Entry[]): string {
  const out: string[] = [];
  for (let i = 0; i < es.length; i++) {
    const e = es[i];
    const t = e.kind === 'head' ? e.text : e.kind === 'pair' ? e.label : '';
    const day = DAYS.find((d) => key(t).startsWith(key(d)));
    if (!day) continue;
    let start = e.kind === 'pair' && key(t).endsWith('starttime') ? e.value : '';
    let end = '';
    for (let j = i + 1; j < es.length && j <= i + 4; j++) {
      const n = es[j];
      if (n.kind === 'pair' && key(n.label) === 'starttime') start ||= n.value;
      else if (!start && n.kind === 'head' && TIME.test(n.text.trim())) start = n.text.trim();
      else if (n.kind === 'pair' && key(n.label) === 'endtime') { end = n.value; break; }
    }
    if (!start || !end || /^(none|closed)$/i.test(start) || /^(none|closed)$/i.test(end)) continue;
    out.push(`${day.slice(0, 3)} ${start}-${end}`);
  }
  return out.join('; ');
}

function details(es: Entry[]): CaqhLocationDetails {
  const ps = pairsOf(es);
  const S = (name: string) => pairsOf(sub(es, name));
  const tax = S('Tax Information'), phones = S('Phone Numbers'), cover = S('Phone Coverage');
  const mgr = S('Office Manager or Business Staff Contact'), bill = S('Billing Contact'), pay = S('Payment and Remittance');
  const billSame = yes(get(bill, ['Office Manager & Billing Contact are same ?', 'Office Manager & Billing Contact are same']));
  const payIdx = idx(pay, ['Office Manager & Payee Contact are same ?', 'Office Manager & Payee Contact are same']);
  const payee = payIdx < 0 || yes(pay[payIdx].value) ? [] : pay.slice(payIdx + 1);
  const billAddr = billSame ? null : address(bill, L.locStreet1, L.locStreet2);
  const payAddr = address(payee, L.locStreet1, L.locStreet2);
  return {
    office_type: get(ps, ['Office Type']) ?? '',
    county: get(ps, ['County']) ?? '',
    email: get(ps, ['Email Address']) ?? '',
    fax: get(phones, ['Fax Number']) ?? get(ps, ['Fax Number']) ?? '',
    correspondence_here: yn(get(ps, ['Can general correspondence be sent to this location?'])),
    mailing: address(S('Mailing Address'), ['Street1', 'Street 1'], ['Street2', 'Street 2']),
    group_npi: get(ps, ['Organization (Type 2) NPI']) ?? '',
    group_medicaid_number: get(ps, ['Group Medicaid Number']) ?? '',
    group_medicare_number: get(ps, ['Group Medicare Number']) ?? '',
    w9_name: get(tax, ['Practice Name as it appears on the W-9']) ?? '',
    group_name: get(tax, ['Group Name']) ?? '',
    // An individual Tax ID can be the provider's SSN, which is only ever stored encrypted: never keep it here.
    tax_id: /individual|ssn|social/i.test(get(tax, ['Type of Tax ID']) ?? '') ? '' : get(tax, ['Tax ID']) ?? '',
    tax_id_type: get(tax, ['Type of Tax ID']) ?? '',
    phone_24_7: yn(get(cover, ['Does this location provide 24hour/7day a week phone coverage?'])),
    phone_coverage_type: get(cover, ['Phone Coverage Type']) ?? '',
    handicap_accessible: yn(get(ps, ['Does this office provide handicapped accessibility ?'])),
    practicing_here: yn(get(ps, ['Do you practice at this location?'])),
    accepting_new_patients: yn(get(ps, ['Do you accept new patients at this practice location?'])),
    office_hours: hours(sub(es, 'Office Hours')),
    office_manager: {
      name: person(mgr), phone: get(mgr, ['Phone Number']) ?? '', fax: get(mgr, ['Fax Number']) ?? '',
      email: get(mgr, ['E-mail Address', 'Email Address']) ?? '',
    },
    billing: billAddr && { ...billAddr, name: get(bill, ['Billing Company Name']) || person(bill) },
    payee: payAddr && { ...payAddr, name: person(payee) },
    check_payable_to: get(pay, ['Check Payable to']) ?? '',
  };
}

function parseLocations(es: Entry[] = []): CaqhPracticeLocation[] {
  // Sub-headings can print in either font, so match them as headings or as empty labels.
  const text = (e: Entry) => key(e.kind === 'head' ? e.text : e.kind === 'pair' ? e.label : '');
  const a = es.findIndex((e) => text(e) === key(L.activeLocations));
  const z = es.findIndex((e) => text(e) === key(L.archivedLocations));
  // Only the "Active Locations" list; archived ones are past sites.
  const list = es.slice(a < 0 ? 0 : a, z < 0 ? es.length : z);
  const starts = L.locStart.map(key);
  const hasStart = list.some((e) => starts.includes(text(e)));
  const groups: Entry[][] = [];
  for (const e of list) {
    if (hasStart ? starts.includes(text(e)) : e.kind === 'pair' && is(e, L.locName)) groups.push([]);
    groups.at(-1)?.push(e);
  }
  return groups.flatMap((g) => {
    const b = pairsOf(g);
    const n = idx(b, L.locName);
    if (n < 0) return [];
    const end = idx(b, L.locMailing, n);
    const mailHead = g.findIndex((e) => headText(e) === key('Mailing Address'));
    const addrEnd = end >= 0 ? end : mailHead < 0 ? b.length : pairsOf(g.slice(0, mailHead)).length;
    const addr = b.slice(n, Math.max(addrEnd, n + 1));
    return [{
      name: b[n].value,
      address_1: get(addr, L.locStreet1) ?? '',
      address_2: get(addr, L.locStreet2) ?? '',
      city: get(addr, L.locCity) ?? '',
      state: get(addr, L.locState) ?? '',
      zip: get(addr, L.locZip) ?? '',
      phone: get(b, L.locPhone, n) ?? '',
      details: details(g),
    }];
  });
}

/** The entries after a sub-heading, up to the next heading. */
function under(es: Entry[], heading: string): Entry[] {
  const k = key(heading);
  const i = es.findIndex((e) => e.kind === 'head' && key(e.text) === k);
  if (i < 0) return [];
  const j = es.findIndex((e, n) => n > i && e.kind === 'head');
  return es.slice(i + 1, j < 0 ? es.length : j);
}
/** Pairs from `start` (a label) up to the first label in `stops`. */
function span(ps: Pair[], start: string[], stops: string[]): Pair[] {
  const i = idx(ps, start);
  if (i < 0) return [];
  const j = ps.findIndex((p, n) => n > i && is(p, stops));
  return ps.slice(i, j < 0 ? ps.length : j);
}
const addr = (ps: Pair[]): CaqhAddress => ({
  address_1: get(ps, L.locStreet1) ?? get(ps, ['Street1']) ?? '', address_2: get(ps, L.locStreet2) ?? get(ps, ['Street2']) ?? '',
  city: get(ps, L.locCity) ?? '', state: (get(ps, L.locState) ?? '').toUpperCase(), zip: get(ps, L.locZip) ?? '',
});
const contact = (b: Pair[], title = ''): CaqhContact => ({
  ...addr(b), name: person(b), title, phone: get(b, ['Phone Number']) ?? '', fax: get(b, ['Fax Number']) ?? '',
  email: get(b, ['Email Address', 'E-mail Address']) ?? '',
});

/** Everything else a long credentialing form asks for (see CaqhProfile). Labels not seen in a real print yet are best guesses. */
function parseProfile(sec: Map<ProviewSection | 'other', Entry[]>, ids: Pair[], spec: Pair[]): CaqhProfile {
  const es = (s: ProviewSection) => sec.get(s) ?? [];
  const personal = pairsOf(es('personal'));
  const home = pairsOf(under(es('personal'), 'Home Address'));
  const mail = pairsOf(under(es('personal'), 'Mailing Address'));
  const mailing = addr(mail);
  const dea = span(ids, L.deaHave, L.deaEnd);
  const cds = span(ids, L.deaEnd, ['Are you a participating Medicare provider?']);
  const mcare = span(ids, ['Are you a participating Medicare provider?'], ['Are you a participating Medicaid provider?']);
  const mcaid = span(ids, ['Are you a participating Medicaid provider?'], [L.ecfmgHave[0]]);
  const ecfmg = span(ids, L.ecfmgHave, ['USMLE No.']);
  const dps = pairsOf(under(es('ids'), 'Texas Department of Public Safety (DPS)'));
  const num = (ps: Pair[]) => get(ps, ['Registration Number', 'Certificate Number', 'Number', 'DPS Number', 'CDS Number', 'CDS Registration Number']) ?? '';
  const edu = pairsOf(es('education'));
  // Country / State / County print just above each school name, so a school's block ends where the next one's starts.
  const starts = edu.map((p, i) => (is(p, L.school) ? i : -1)).filter((i) => i >= 0);
  const schools = starts.map((at, n) => {
    const b = edu.slice(at, starts[n + 1] ?? edu.length);
    const before = edu.slice(n === 0 ? 0 : starts[n - 1] + 1, at).filter((p) => is(p, ['Country', 'State', 'County']));
    const ps = [...b, ...before];
    return {
      ...addr(ps), school: b[0].value, degree: get(b, L.degree) ?? '',
      start: ym(get(b, ['Professional School Start Date', 'Start Date'])), end: ym(get(b, ['Professional School End Date', 'End Date'])),
      graduation_date: iso(get(b, ['Graduation Date'])), completed: yn(get(b, ['Did you complete your professional education at this school?'])),
    };
  });
  const bIdx = idx(spec, L.boardCertified);
  const bEnd = bIdx < 0 ? -1 : idx(spec, L.secondarySpecialty, bIdx);
  const board = bIdx < 0 ? [] : spec.slice(bIdx, bEnd < 0 ? spec.length : bEnd);
  // The three "listed in the directory … By HMO / PPO / POS" questions print as one wrapped label; answers follow it.
  const dir = { hmo: '' as YesNo, ppo: '' as YesNo, pos: '' as YesNo };
  const se = es('specialty');
  const di = se.findIndex((e) => e.kind === 'pair' && /listed in the directory/i.test(e.label));
  if (di >= 0) {
    const d = se[di] as { kind: 'pair' } & Pair;
    const plans = [...d.label.matchAll(/\bBy (HMO|PPO|POS)\b/gi)].map((m) => m[1].toLowerCase() as 'hmo' | 'ppo' | 'pos');
    const answers = [d.value, ...se.slice(di + 1, di + 1 + plans.length).map((e) => (e.kind === 'head' ? e.text : ''))]
      .filter((a) => /^(yes|no)$/i.test(a.trim()));
    plans.forEach((pl, i) => { dir[pl] = yn(answers[i]); });
  }
  const hosp = pairsOf(es('hospital'));
  const work = pairsOf(es('work'));
  const gapAt = es('work').findIndex((e) => key(e.kind === 'head' ? e.text : e.kind === 'pair' ? e.label : '') === key(L.gapStart[0]));
  const milAt = es('work').findIndex((e) => key(e.kind === 'head' ? e.text : '') === key(L.workEnd[0]) || (e.kind === 'pair' && is(e, L.workEnd)));
  const gapPairs = gapAt < 0 ? [] : pairsOf(es('work').slice(gapAt + 1, milAt > gapAt ? milAt : undefined));
  const refs = pairsOf(es('references'));
  const refStart = refs.some((p) => is(p, ['Provider Type'])) ? ['Provider Type'] : ['First Name'];
  const disclosures: Record<string, YesNo> = {};
  for (const p of pairsOf(es('disclosures'))) {
    const n = p.label.match(/^(\d{1,2})\./)?.[1];
    if (n && p.value) disclosures[n] = yn(p.value);
  }
  return {
    provider_type: get(pairsOf(es('prepare')), ['Provider Type']) ?? '',
    graduate_type: get(edu, ['Graduate Type']) ?? '',
    other_names: yn(get(personal, ['Have you used other names?'])),
    home: { ...addr(home), county: get(home, ['County']) ?? '', country: get(home, ['Country']) ?? '' },
    mailing: mailing.address_1 || mailing.city ? mailing : null,
    home_phone: get(personal, ['Home Phone']) ?? '',
    cell_phone: get(personal, ['Personal Cell Phone', 'Cell Phone']) ?? '',
    correspondence_phone: get(personal, ['Correspondence Telephone']) ?? '',
    correspondence_fax: get(personal, ['Correspondence Fax']) ?? '',
    email: get(personal, ['Primary E-mail Address', 'Primary Email Address']) ?? '',
    birth_city: get(personal, ['Birth City']) ?? '',
    birth_state: get(personal, ['Birth State']) ?? '',
    birth_country: get(personal, ['Birth Country']) ?? '',
    us_citizen: yn(get(personal, ['Are you a US Citizen', 'Are you a US Citizen?'])),
    citizenship_country: get(personal, ['Citizenship Country']) ?? '',
    work_eligible: yn(get(personal, ['Are you eligible to work in the United States', 'Are you eligible to work in the United States?'])),
    visa_number: get(personal, ['Visa Number']) ?? '',
    visa_status: get(personal, ['Visa Status']) ?? '',
    upin: get(personal, ['UPIN', 'UPIN Number']) ?? '',
    dea_have: yn(dea[0]?.value),
    dea_issue_date: iso(get(dea, L.licenseIssue)),
    cds_have: yn(cds[0]?.value),
    cds: yes(cds[0]?.value) ? { number: num(cds), state: (get(cds, ['State']) ?? '').toUpperCase(), issue_date: iso(get(cds, L.licenseIssue)), exp_date: iso(get(cds, L.licenseExp)) } : null,
    dps: num(dps) ? { number: num(dps), issue_date: iso(get(dps, L.licenseIssue)), exp_date: iso(get(dps, L.licenseExp)) } : null,
    medicare_participating: yn(mcare[0]?.value),
    medicare_number: get(mcare, ['Medicare Number', 'Medicare Provider Number', 'PTAN']) ?? '',
    medicaid_participating: yn(mcaid[0]?.value),
    medicaid_number: get(mcaid, ['Medicaid Number', 'Medicaid Provider Number']) ?? '',
    ecfmg_have: yn(ecfmg[0]?.value),
    ecfmg_number: get(ecfmg, ['ECFMG Number']) ?? '',
    ecfmg_issue_date: iso(get(ecfmg, ['Issue Date', 'ECFMG Issue Date'])),
    education: schools,
    primary_board: yes(board[0]?.value) ? {
      board: get(board, L.boardName) ?? '', number: get(board, ['Certification Number']) ?? '',
      initial_date: iso(get(board, ['Initial Certification Date'])), recert_date: iso(get(board, ['Last Recertification Date'])),
      exp_date: iso(get(board, L.boardExp)),
    } : null,
    directory: dir,
    hospital_admitting: yn(get(hosp, ['Do you have admitting privileges at one or more hospitals?'])),
    hospitals: blocks(hosp, ['Hospital Name', 'Facility Name']).map((b) => ({
      ...addr(b), name: b[0].value, start: ym(get(b, ['Start Date', 'Affiliation Start Date'])), end: ym(get(b, ['End Date'])),
      privileges: get(b, ['Privilege Status', 'Admitting Privilege Status', 'Type of Privileges', 'Staff Category']) ?? '',
    })),
    military_served: yn(get(work, L.workEnd.slice(1))),
    military_active: yn(get(work, ['Are you currently on active military duty?'])),
    gaps: blocks(gapPairs, L.jobStart).map((g) => ({ start: ym(get(g, L.jobStart)), end: ym(get(g, L.jobEnd)), explanation: get(g, L.gapExplain) ?? '' }))
      .filter((g) => g.start || g.explanation),
    references: blocks(refs, refStart).map((b) => contact(b, refStart[0] === 'Provider Type' ? b[0].value : get(b, ['Title']) ?? '')),
    credentialing_contacts: blocks(pairsOf(es('credentialing')), ['First Name']).map((b) => ({
      ...contact(b), primary: yn(get(b, ['Primary Credentialing Contact'])), locations: get(b, ['Location']) ?? '',
    })),
    disclosures,
  };
}

export function parseProview(lines: TextLine[], today = todayIso()): ParseResult {
  const sec = bySection(proviewEntries(lines));
  const P = (s: ProviewSection) => pairsOf(sec.get(s));
  const personal = P('personal'), ids = P('ids'), edu = P('education'), spec = P('specialty'), ins = P('insurance');
  const all = [...sec.values()].flatMap(pairsOf);
  const raw: RawFields = {};
  const forced: Partial<Record<string, Confidence>> = {};

  raw.legal_first_name = get(personal, L.firstName);
  raw.legal_last_name = get(personal, L.lastName);
  raw.middle_name = get(personal, L.middleName);
  raw.suffix = get(personal, L.suffix);
  raw.gender = get(personal, L.gender);
  raw.dob = get(personal, L.dob);
  raw.ssn = get(personal, L.ssn);
  raw.individual_npi = get(personal, L.npi) ?? get(all, L.npi);
  const deg = get(personal, L.degree) ?? get(edu, L.degree);
  raw.degree = deg === undefined ? undefined : (deg.match(/\(([A-Za-z.-]{2,10})\)\s*$/)?.[1] ?? deg);

  const header = lines.map((l) => l.text).join('\n');
  raw.caqh_id = header.match(PROVIEW_HEADER.caqhId)?.[1];
  raw.caqh_last_attest_date = header.match(PROVIEW_HEADER.attestDate)?.[1];

  const spIdx = idx(spec, L.primarySpecialty);
  const sp = get(spec, L.primarySpecialty);
  if (sp !== undefined) {
    const m = sp.match(/^(.*?)\s*\(([0-9A-Z]{10})\)\s*$/);
    raw.primary_specialty = m ? m[1] : sp;
    raw.taxonomy_primary = m?.[2];
  }
  const boardIdx = idx(spec, L.boardCertified, Math.max(spIdx, 0));
  if (boardIdx >= 0) {
    const secIdx = idx(spec, L.secondarySpecialty, boardIdx);
    const board = spec.slice(boardIdx, secIdx < 0 ? spec.length : secIdx);
    raw.board_certified = board[0].value;
    raw.board_name = get(board, L.boardName);
    raw.board_cert_exp = get(board, L.boardExp);
  }

  const practiceLocations = parseLocations(sec.get('locations'));
  const licenses = activeLicenses(parseLicenses(ids), today, homeState(practiceLocations));
  const dIdx = idx(ids, L.deaHave);
  if (dIdx >= 0) {
    const cds = idx(ids, L.deaEnd, dIdx);
    const dea = ids.slice(dIdx, cds < 0 ? ids.length : cds);
    if (/^n/i.test(dea[0].value)) {
      raw.dea_number = 'N/A';
      raw.dea_exp = '';
      forced.dea_exp = 'parsed'; // no DEA, so no expiration either
    } else {
      raw.dea_number = get(dea, L.deaNumber);
      raw.dea_exp = get(dea, L.deaExp);
    }
  }

  raw.medical_school = get(edu, L.school);
  raw.graduation_year = year(get(edu, L.gradDate));
  const res = get([...P('training'), ...edu], L.residencyEnd);
  raw.residency_completion_year = res === undefined ? undefined : year(res);

  const malpracticePolicies = latestPolicies(parsePolicies(ins));
  const answers = P('disclosures').filter((p) => /^\d+\./.test(p.label) && p.value);
  if (answers.length) raw.adverse_action_disclosed = answers.some((p) => yes(p.value)) ? 'Yes' : 'No';

  return {
    ok: true, ...buildProvider(raw, licenses, malpracticePolicies, forced), profile: parseProfile(sec, ids, spec),
    practiceLocations, workHistory: parseWork(sec.get('work')), licenses, malpracticePolicies,
  };
}

export type RawFields = Partial<Record<keyof Provider | 'ssn', string>>;

/**
 * Provider fields from the raw printed answers plus the main license and latest policy, checked by
 * CAQH_FIELD_MAP. An undefined raw value means its label was not found. The SSN comes back apart.
 */
export function buildProvider(fields: RawFields, [lic]: ProviderLicense[], [pol]: MalpracticePolicy[], forced: Partial<Record<string, Confidence>> = {}) {
  const raw: RawFields = {
    ...fields,
    ...(lic && { primary_license_state: lic.state, primary_license_number: lic.number, primary_license_effective: lic.issue_date, primary_license_exp: lic.exp_date }),
    ...(pol && { malpractice_policy_no: pol.policy_no, malpractice_carrier: pol.carrier, malpractice_per_claim: pol.per_claim, malpractice_aggregate: pol.aggregate, malpractice_exp: pol.exp_date }),
  };
  const provider: Partial<Provider> = {};
  const confidence: Record<string, Confidence> = {};
  let ssnPlain: string | undefined;
  for (const rule of CAQH_FIELD_MAP) {
    const r = raw[rule.field];
    const value = r === undefined ? '' : (rule.normalize ?? ((s: string) => s))(r.trim());
    let conf: Confidence =
      value === '' ? (rule.optional && r !== undefined ? 'parsed' : 'missing')
      : rule.pattern && !rule.pattern.test(value) ? 'uncertain'
      : 'parsed';
    const f = forced[rule.field];
    if (f && conf !== 'uncertain') conf = f;
    if (rule.field === 'ssn') {
      if (value) { ssnPlain = value; provider.ssn_last4 = value.slice(-4); }
      confidence.ssn = conf;
    } else {
      (provider as Record<string, unknown>)[rule.field] = value;
      confidence[rule.field] = conf;
    }
  }
  return { provider, confidence, ssnPlain };
}
