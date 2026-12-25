import type { CaqhPracticeLocation, CaqhProfile, Confidence, MalpracticePolicy, Provider, ProviderLicense, WorkHistoryItem } from '../../../core/model/types';
import { CAQH_FIELD_MAP, CAQH_SECTIONS, LOCATION_LABELS, type SectionKey } from './caqh-field-map';
import type { TextLine } from '../../../files/extract';
import { isProview, parseProview } from './parse-proview';
import { isStdApp, parseStdApp } from './parse-std-app';

export type ParseResult =
  | {
      ok: true;
      provider: Partial<Provider>;
      confidence: Record<string, Confidence>;
      practiceLocations: CaqhPracticeLocation[];
      /** Extra details for long forms (ProView prints and Provider Application forms). */
      profile?: CaqhProfile;
      /** All active licenses, main one first. */
      licenses: ProviderLicense[];
      /** Latest malpractice policy, then the one before it. */
      malpracticePolicies: MalpracticePolicy[];
      /** Jobs from CAQH work history (ids are added on import). Gap explanations sit on the job before the gap. */
      workHistory: Array<Omit<WorkHistoryItem, 'id'>>;
      /** Plain SSN for the caller to encrypt immediately. Never stored as-is. */
      ssnPlain?: string;
    }
  | { ok: false; error: string };

export const NOT_CAQH = 'No readable CAQH text found';

const norm = (s: string) => s.trim().toLowerCase();

function splitSections(lines: TextLine[]): Map<SectionKey, string[]> {
  const out = new Map<SectionKey, string[]>();
  let current: SectionKey | null = null;
  for (const { text } of lines) {
    const hit = (Object.entries(CAQH_SECTIONS) as Array<[SectionKey, string[]]>)
      .find(([, names]) => names.some((n) => norm(n) === norm(text)));
    if (hit) {
      current = hit[0];
      if (!out.has(current)) out.set(current, []); // headers repeat across page breaks
    } else if (current) out.get(current)!.push(text);
  }
  return out;
}

const kv = (line: string): [string, string] | null => {
  const i = line.indexOf(':');
  return i > 0 ? [line.slice(0, i).trim(), line.slice(i + 1).trim()] : null;
};

function parseLocations(lines: string[]): CaqhPracticeLocation[] {
  const locs: CaqhPracticeLocation[] = [];
  let cur: CaqhPracticeLocation | null = null;
  const is = (label: string, list: string[]) => list.some((l) => norm(l) === norm(label));
  for (const line of lines) {
    if (/^Location \d+$/i.test(line)) {
      cur = { name: '', address_1: '', address_2: '', city: '', state: '', zip: '', phone: '' };
      locs.push(cur);
      continue;
    }
    const pair = kv(line);
    if (!pair) continue;
    if (!cur) { cur = { name: '', address_1: '', address_2: '', city: '', state: '', zip: '', phone: '' }; locs.push(cur); }
    const [k, v] = pair;
    if (is(k, LOCATION_LABELS.name)) cur.name = v;
    else if (is(k, LOCATION_LABELS.address)) cur.address_1 = v;
    else if (is(k, LOCATION_LABELS.phone)) cur.phone = v;
    else if (is(k, LOCATION_LABELS.cityStateZip)) {
      const m = v.match(/^(.+?),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/);
      if (m) [cur.city, cur.state, cur.zip] = [m[1], m[2], m[3]];
      else cur.city = v;
    }
  }
  return locs;
}

export function parseCaqh(lines: TextLine[]): ParseResult {
  if (isStdApp(lines)) return parseStdApp(lines);
  if (isProview(lines)) return parseProview(lines);
  const sections = splitSections(lines);
  if (sections.size < 3) return { ok: false, error: NOT_CAQH };

  const provider: Partial<Provider> = {};
  const confidence: Record<string, Confidence> = {};
  let ssnPlain: string | undefined;

  const pairs = new Map<SectionKey, Map<string, string>>();
  for (const [key, ls] of sections) {
    const m = new Map<string, string>();
    for (const l of ls) {
      const p = kv(l);
      if (p && !m.has(norm(p[0]))) m.set(norm(p[0]), p[1]);
    }
    pairs.set(key, m);
  }

  for (const rule of CAQH_FIELD_MAP) {
    const m = pairs.get(rule.section);
    const raw = rule.labels.map((l) => m?.get(norm(l))).find((v) => v !== undefined);
    const value = raw === undefined ? '' : (rule.normalize ?? ((s: string) => s))(raw.trim());
    const conf: Confidence =
      value === '' ? (rule.optional && raw !== undefined ? 'parsed' : 'missing')
      : rule.pattern && !rule.pattern.test(value) ? 'uncertain'
      : 'parsed';
    if (rule.field === 'ssn') {
      if (value) {
        ssnPlain = value;
        provider.ssn_last4 = value.slice(-4);
      }
      confidence.ssn = conf;
    } else {
      (provider as Record<string, unknown>)[rule.field] = value;
      confidence[rule.field] = conf;
    }
  }

  const p = provider;
  const licenses: ProviderLicense[] = p.primary_license_number ? [{
    state: p.primary_license_state ?? '', number: p.primary_license_number, type: p.degree ?? '', status: '',
    issue_date: p.primary_license_effective ?? '', exp_date: p.primary_license_exp ?? '',
  }] : [];
  const malpracticePolicies: MalpracticePolicy[] = p.malpractice_carrier || p.malpractice_policy_no ? [{
    carrier: p.malpractice_carrier ?? '', policy_no: p.malpractice_policy_no ?? '', per_claim: p.malpractice_per_claim ?? '',
    aggregate: p.malpractice_aggregate ?? '', effective_date: '', exp_date: p.malpractice_exp ?? '',
  }] : [];
  return { ok: true, provider, confidence, practiceLocations: parseLocations(sections.get('locations') ?? []), licenses, malpracticePolicies, workHistory: [], ssnPlain };
}
