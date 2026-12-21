import { todayIso } from '../model/dates';
import type { CaqhPracticeLocation, Confidence, MalpracticePolicy, Provider, ProviderLicense, WorkHistoryItem } from '../model/types';
import {
  CAQH_FIELD_MAP, PROVIEW_HEADER, PROVIEW_LABELS as L, PROVIEW_SECTIONS, type ProviewSection,
} from './caqh-field-map';
import type { TextCell, TextLine } from './extract';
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
const yes = (s?: string) => /^y/i.test(s ?? '');
const money = (s: string) => s.replace(/[$,\s]/g, '').replace(/\.00$/, '');
const year = (s?: string) => (s ?? '').match(/(\d{4})\s*$/)?.[1] ?? s;

const iso = (s?: string) => {
  const m = (s ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : (s ?? '').trim();
};

/**
 * Every active license, main one first. Active = status not inactive/expired, and
 * not past its expiration date. Main = TX, not an RN/LVN base license, practicing there.
 */
function activeLicenses(ps: Pair[], today: string): ProviderLicense[] {
  const end = idx(ps, L.deaHave);
  const all = blocks(end < 0 ? ps : ps.slice(0, end), L.licenseState).map((b) => ({
    practice: yes(get(b, L.licensePractice)),
    lic: {
      state: (get(b, L.licenseState) ?? '').toUpperCase(), number: get(b, L.licenseNumber) ?? '',
      type: get(b, L.licenseType) ?? '', status: get(b, L.licenseStatus) ?? '',
      issue_date: iso(get(b, L.licenseIssue)), exp_date: iso(get(b, L.licenseExp)),
    },
  }));
  const active = all.filter(({ lic }) => lic.number && !L.inactiveStatus.test(lic.status)
    && !(/^\d{4}-\d{2}-\d{2}$/.test(lic.exp_date) && lic.exp_date < today));
  const score = ({ lic, practice }: (typeof all)[number]) =>
    (lic.state === 'TX' ? 8 : 0) + (/^(RN|LVN|LPN)$/i.test(lic.type) ? 0 : 4) + (practice ? 2 : 0) + (/^active$/i.test(lic.status) ? 1 : 0);
  return active.sort((a, b) => score(b) - score(a)).map((x) => x.lic);
}

/** Latest policy (by current expiration date), then the one before it. */
function latestPolicies(ins: Pair[]): MalpracticePolicy[] {
  return blocks(ins, L.policyNumber)
    .map((b) => ({
      carrier: get(b, L.carrier) ?? '', policy_no: get(b, L.policyNumber) ?? '',
      per_claim: get(b, L.perClaim) ?? '', aggregate: get(b, L.aggregate) ?? '',
      effective_date: iso(get(b, L.policyEffective)), exp_date: iso(get(b, L.policyExp)),
    }))
    .sort((a, b) => b.exp_date.localeCompare(a.exp_date) || b.effective_date.localeCompare(a.effective_date))
    .slice(0, 2);
}

/** MM/YYYY (or MM/DD/YYYY) to YYYY-MM. */
const ym = (s?: string) => {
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
  }));
  if (gapPairs.length && jobs.length) {
    // Gap records repeat Start Date / End Date / Gap Explanation.
    const gaps = blocks(gapPairs, L.jobStart);
    for (const gp of gaps) {
      const why = get(gp, L.gapExplain) ?? '';
      if (!why) continue;
      const from = ym(get(gp, L.jobStart)), to = ym(get(gp, L.jobEnd));
      const before = jobs.filter((j) => j.end_date !== 'Present' && j.end_date <= from).sort((x, y) => y.end_date.localeCompare(x.end_date))[0];
      const after = jobs.filter((j) => j.start_date >= to).sort((x, y) => x.start_date.localeCompare(y.start_date))[0];
      const job = before ?? after ?? jobs[0];
      const note = `${why} (gap ${from} to ${to})`;
      job.gap_explanation = job.gap_explanation ? `${job.gap_explanation}; ${note}` : note;
    }
  }
  return jobs;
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
  const groups: Pair[][] = [];
  for (const e of list) {
    if (hasStart ? starts.includes(text(e)) : e.kind === 'pair' && is(e, L.locName)) groups.push([]);
    if (e.kind === 'pair') groups.at(-1)?.push(e);
  }
  return groups.flatMap((b) => {
    const n = idx(b, L.locName);
    if (n < 0) return [];
    const end = idx(b, L.locMailing, n);
    const addr = b.slice(n, end < 0 ? b.length : end);
    return [{
      name: b[n].value,
      address_1: get(addr, L.locStreet1) ?? '',
      address_2: get(addr, L.locStreet2) ?? '',
      city: get(addr, L.locCity) ?? '',
      state: get(addr, L.locState) ?? '',
      zip: get(addr, L.locZip) ?? '',
      phone: get(b, L.locPhone, n) ?? '',
    }];
  });
}

export function parseProview(lines: TextLine[], today = todayIso()): ParseResult {
  const sec = bySection(proviewEntries(lines));
  const P = (s: ProviewSection) => pairsOf(sec.get(s));
  const personal = P('personal'), ids = P('ids'), edu = P('education'), spec = P('specialty'), ins = P('insurance');
  const all = [...sec.values()].flatMap(pairsOf);
  const raw: Partial<Record<keyof Provider | 'ssn', string>> = {};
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

  const licenses = activeLicenses(ids, today);
  const lic = licenses[0];
  if (lic) {
    raw.primary_license_state = lic.state;
    raw.primary_license_number = lic.number;
    raw.primary_license_effective = lic.issue_date;
    raw.primary_license_exp = lic.exp_date;
  }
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

  const malpracticePolicies = latestPolicies(ins);
  const pol = malpracticePolicies[0];
  if (pol) {
    raw.malpractice_policy_no = pol.policy_no;
    raw.malpractice_carrier = pol.carrier;
    raw.malpractice_per_claim = pol.per_claim;
    raw.malpractice_aggregate = pol.aggregate;
    raw.malpractice_exp = pol.exp_date;
  }

  const answers = P('disclosures').filter((p) => /^\d+\./.test(p.label) && p.value);
  if (answers.length) raw.adverse_action_disclosed = answers.some((p) => yes(p.value)) ? 'Yes' : 'No';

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
  return { ok: true, provider, confidence, practiceLocations: parseLocations(sec.get('locations')), workHistory: parseWork(sec.get('work')),
    licenses, malpracticePolicies: malpracticePolicies.map((m) => ({ ...m, per_claim: money(m.per_claim), aggregate: money(m.aggregate) })), ssnPlain };
}
