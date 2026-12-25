import { todayIso } from '../../../core/model/dates';
import { digitsOnly } from '../../../core/model/ssn';
import type { CaqhAddress, CaqhPracticeLocation, CaqhProfile, MalpracticePolicy, ProviderLicense, WorkHistoryItem, YesNo } from '../../../core/model/types';
import { STD_APP_HEADER, STD_APP_LABELS as L } from './caqh-field-map';
import type { TextCell, TextLine } from '../../../files/extract';
import type { ParseResult } from './parse-caqh';
import { activeLicenses, attachGaps, buildProvider, homeState, iso, latestPolicies, year, yes, ym, type RawFields } from './parse-proview';

/*
 * CAQH "Provider Application" PDF: a filled paper form. Answers print in one font,
 * the form's own text in others. An answer sits just above its small label; a tick
 * box is an "X" just left of its option (YES / NO / ...). Extra locations, policies
 * and jobs are on supplemental pages that reuse the same labels.
 */
interface Cell extends TextCell { page: number; y: number; key: string }
type Label = string | RegExp;

/** Side notes print left of this x. */
const FORM_LEFT = 95;
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Reading position: grows down the page and from page to page. */
const pos = (c: { page: number; y: number }) => c.page * 1000 - c.y;
const is = (c: Cell, l: Label) => (typeof l === 'string' ? c.key === l : l.test(c.key));
/** A tick box's "X" prints just left of its option. */
const isTickOf = (t: Cell, c: Cell) => t.text === 'X' && t.page === c.page && Math.abs(t.y - c.y) <= 9 && c.x - t.x > 3 && c.x - t.x <= 25;
const isOption = (c: Cell) => c.key === 'yes' || c.key === 'no';

/** True for the Provider Application form: its page header plus numbered sections. */
export function isStdApp(lines: TextLine[]): boolean {
  const sections = new Set(lines.map((l) => l.cells?.[0]?.text.match(/^section (\d)$/i)?.[1]).filter(Boolean));
  return sections.size >= 3 && lines.some((l) => STD_APP_HEADER.caqhId.test(l.text));
}

/** Some of the form's labels, with the answers printed around them. */
class Form {
  constructor(readonly labels: Cell[], readonly values: Cell[], readonly ticks: Cell[]) {}

  all(l: Label): Cell[] { return this.labels.filter((c) => is(c, l)); }
  first(l: Label): Cell | undefined { return this.labels.find((c) => is(c, l)); }

  /** One part per `start` label, up to the next one. Labels on one printed row can differ by a few points. */
  split(start: Label): Form[] {
    const at = this.all(start).map((c) => pos(c) - 5);
    return at.map((from, i) => new Form(this.labels.filter((c) => pos(c) >= from && pos(c) < (at[i + 1] ?? Infinity)), this.values, this.ticks));
  }

  onPageOf(c: Cell): Form { return new Form(this.labels.filter((l) => l.page === c.page), this.values, this.ticks); }

  /** The answer printed above a label. `until` replaces the next label on the row as the right edge. */
  above(l: Label, until?: Label): string | undefined {
    const c = this.first(l);
    if (!c) return undefined;
    const row = this.labels.filter((o) => o.page === c.page && Math.abs(o.y - c.y) <= 5 && o.x > c.x + 5 && (!until || is(o, until)));
    const right = Math.min(...row.map((o) => o.x)) - 10;
    const hits = this.values.filter((v) => v.page === c.page && v.y - c.y > 6 && v.y - c.y <= 18 && v.x >= c.x - 10 && v.x < right);
    const near = Math.min(...hits.map((v) => v.y));
    return hits.filter((v) => v.y - near <= 3).map((v) => v.text).join(' ');
  }

  /** The answer printed right of a label, within `width` points of where the label starts. */
  right(l: Label, width: number): string | undefined {
    const c = this.first(l);
    return c && this.values.filter((v) => v.page === c.page && Math.abs(v.y - c.y) <= 6 && v.x > c.x + c.w - 3 && v.x < c.x + width)
      .map((v) => v.text).join(' ');
  }

  /** Free text printed under a label, up to the next label. */
  below(l: Label): string {
    const c = this.first(l);
    if (!c) return '';
    const next = Math.max(...this.labels.filter((o) => o.page === c.page && o.y < c.y - 5).map((o) => o.y), c.y - 90);
    return this.values.filter((v) => v.page === c.page && v.y < c.y - 5 && v.y > next + (next > c.y - 90 ? 18 : 0)).map((v) => v.text).join(' ');
  }

  /** True when the box left of this option is ticked. */
  ticked(l: Label | Cell | undefined): boolean {
    const c = l && (typeof l === 'string' || l instanceof RegExp ? this.first(l) : l);
    return !!c && this.ticks.some((t) => isTickOf(t, c));
  }

  /** The YES / NO box ticked right of a question. */
  yesNo(l: Label | Cell): YesNo {
    const c = typeof l === 'string' || l instanceof RegExp ? this.first(l) : l;
    if (!c) return '';
    const row = this.labels.filter((o) => o.page === c.page && Math.abs(o.y - c.y) <= 9 && o.x > c.x + c.w - 3);
    const end = Math.min(...row.filter((o) => !isOption(o)).map((o) => o.x));
    const options = row.filter((o) => isOption(o) && o.x < end);
    const hit = options.find((o) => this.ticked(o));
    return hit ? (hit.key === 'yes' ? 'Yes' : 'No') : '';
  }

  address(street: Label = L.number): CaqhAddress {
    return {
      address_1: this.above(street, L.suite) ?? '', address_2: this.above(L.suite) ?? '', city: this.above(L.city) ?? '',
      state: (this.above(L.state) ?? '').toUpperCase(), zip: this.above(L.zip) ?? '',
    };
  }

  person() {
    return {
      name: [this.above(L.firstName), this.above(L.middleInitial), this.above(L.lastName)].filter(Boolean).join(' '),
      phone: this.above(L.phone) ?? '', fax: this.above(L.fax) ?? '', email: this.above(L.email) ?? '',
    };
  }
}

interface Section { no: string; location: number; form: Form }

/** The form's sections in print order. Pages without its header are uploaded documents and are left out. */
function sections(lines: TextLine[]): Section[] {
  const id = lines.map((l) => l.text.match(STD_APP_HEADER.caqhId)?.[1]).find(Boolean)!;
  const pages = new Map<number, TextLine[]>();
  for (const l of lines) pages.set(l.page, [...(pages.get(l.page) ?? []), l]);
  const out: Section[] = [];
  for (const [page, ls] of pages) {
    const cells = ls.flatMap((l) => (l.cells ?? []).map((c): Cell => ({ ...c, page, y: l.y, key: key(c.text) })));
    // Answers use the font of the page header ("CAQH Provider ID : ..."); page 1 prints the ID in a box instead.
    const font = cells.find((c) => STD_APP_HEADER.caqhId.test(c.text) || c.text === id)?.font;
    if (!font) continue;
    const heads = cells.filter((c) => c.x < 60 && /^section( \d+)?$/i.test(c.text));
    const location = Number(ls.map((l) => l.text.match(/LOCATION\*\s*#\s*(\d+)/i)?.[1]).find(Boolean) ?? 1);
    heads.forEach((h, i) => {
      const inside = cells.filter((c) => c.y <= h.y + 5 && c.y > (heads[i + 1]?.y ?? -Infinity) + 5);
      const right = inside.filter((c) => c.x >= FORM_LEFT);
      const labels = right.filter((c) => c.font !== font);
      const printed = right.filter((c) => c.font === font);
      const ticks = printed.filter((t) => labels.some((c) => isTickOf(t, c)));
      out.push({ no: h.text.replace(/\D/g, ''), location, form: new Form(labels, printed.filter((c) => !ticks.includes(c)), ticks) });
    });
  }
  return out;
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
/** "Mon 8:00 AM-6:00 PM; Tue ..." from rows of time, A/P, time, A/P. */
function hours(f: Form): string {
  return DAYS.flatMap((day) => {
    const c = f.first(day);
    if (!c) return [];
    const end = Math.min(...f.labels.filter((o) => DAYS.includes(o.key) && o.page === c.page && Math.abs(o.y - c.y) <= 9 && o.x > c.x).map((o) => o.x));
    const row = f.values.filter((v) => v.page === c.page && Math.abs(v.y - c.y) <= 9 && v.x > c.x && v.x < end).sort((a, b) => a.x - b.x).map((v) => v.text);
    const times = row.join(' ').match(/^(\d{1,2}:?\d{2}) ([AP]) (\d{1,2}:?\d{2}) ([AP])$/);
    if (!times) return [];
    const t = (s: string) => s.replace(/^(\d{1,2}):?(\d{2})$/, '$1:$2');
    return [`${day[0].toUpperCase()}${day.slice(1, 3)} ${t(times[1])} ${times[2]}M-${t(times[3])} ${times[4]}M`];
  }).join('; ');
}

function parseLocation(f: Form, no: number, ssn: string): CaqhPracticeLocation[] {
  const at = f.first(L.practiceName);
  if (!at) return [];
  const main = f.onPageOf(at);
  const [manager, billing] = main.split(L.lastName);
  const name = main.above(L.practiceName) ?? '';
  const where = main.address();
  if (!name && !where.address_1) return [];
  const pay = f.first(L.payableTo);
  const payee = pay && f.onPageOf(pay).split(L.lastName)[0];
  const contact = (c?: Form) => {
    const a = c?.address();
    return c && a && (a.address_1 || a.city) ? { ...a, name: c.person().name } : null;
  };
  const individual = main.ticked(L.useIndividual);
  const taxId = main.above(L.groupTaxId) ?? '';
  const coverage = f.first(L.phoneCoverage);
  // The 24/7 boxes sit on the row under the question.
  const covered = coverage && f.labels.filter((o) => isOption(o) && o.page === coverage.page && o.y < coverage.y && o.y >= coverage.y - 22).find((o) => f.ticked(o));
  return [{
    name, ...where, phone: main.above(L.phone) ?? '',
    details: {
      office_type: no === 1 ? 'Primary Practice' : '', county: '', email: main.above(L.officeEmail) ?? '', fax: main.above(L.fax) ?? '',
      correspondence_here: main.yesNo(L.correspondence), mailing: null,
      group_npi: '', group_medicaid_number: '', group_medicare_number: '', // not on this form
      w9_name: main.above(L.w9Name) ?? '', group_name: '',
      // An individual Tax ID can be the provider's SSN, which is only ever stored encrypted: never keep it here.
      tax_id: individual || (ssn && digitsOnly(taxId) === ssn) ? '' : taxId,
      tax_id_type: individual ? 'Individual' : main.ticked(L.useGroup) ? 'Group' : '',
      phone_24_7: covered ? (covered.key === 'yes' ? 'Yes' : 'No') : '', phone_coverage_type: '',
      handicap_accessible: f.yesNo(L.ada), accepting_new_patients: f.yesNo(L.newPatients), office_hours: hours(f), practicing_here: main.yesNo(L.practicingHere),
      office_manager: manager?.person() ?? { name: '', phone: '', fax: '', email: '' },
      billing: contact(billing), payee: contact(payee), check_payable_to: f.above(L.payableTo) ?? '',
    },
  }];
}

const parseLicenses = (f: Form): ProviderLicense[] => f.split(L.licenseNumber).map((b) => ({
  state: (b.above(L.licenseState) ?? '').toUpperCase(), number: b.above(L.licenseNumber) ?? '', type: b.above(L.licenseType) ?? '',
  status: b.above(L.licenseStatus) ?? '', issue_date: iso(b.above(L.licenseIssue)), exp_date: iso(b.above(L.licenseExp)), practicing: b.yesNo(L.licensePractice),
}));

const parsePolicies = (f: Form): MalpracticePolicy[] => {
  const boxes = f.all(L.selfInsured);
  return f.split(L.carrier).map((b, i) => ({
    carrier: b.above(L.carrier) ?? '', policy_no: b.above(L.policyNumber) ?? '', per_claim: b.above(L.perClaim) ?? '', aggregate: b.above(L.aggregate) ?? '',
    effective_date: iso(b.above(L.policyEffective)), exp_date: iso(b.above(L.policyExp)), original_effective_date: iso(b.above(L.policyOriginal)),
    ...b.address(), phone: '', coverage_type: '',
    individual: (b.ticked(L.individual) ? 'Yes' : b.ticked(L.shared) ? 'No' : '') as YesNo, self_insured: boxes[i] ? f.yesNo(boxes[i]) : '' as YesNo,
  })).filter((p) => p.carrier || p.policy_no);
};

const parseJobs = (f: Form): Array<Omit<WorkHistoryItem, 'id'>> => f.split(L.jobName).map((b) => ({
  organization: b.above(L.jobName) ?? '', role: '', start_date: ym(b.above(L.jobStart)),
  end_date: /^present$/i.test(b.above(L.jobEnd) ?? '') ? 'Present' : ym(b.above(L.jobEnd)), gap_explanation: '',
  ...b.address(), phone: b.above(L.phone) ?? '', fax: b.above(L.fax) ?? '', reason_left: b.below(L.jobLeftWhy),
})).filter((j) => j.organization);

export function parseStdApp(lines: TextLine[], today = todayIso()): ParseResult {
  const all = sections(lines);
  /** All pages of one section, supplemental ones included. */
  const S = (no: number, from = all) => {
    const parts = from.filter((s) => s.no === String(no)).map((s) => s.form);
    return new Form(parts.flatMap((p) => p.labels), parts.flatMap((p) => p.values), parts.flatMap((p) => p.ticks));
  };
  const ids = S(1), edu = S(2), spec = S(3), hosp = S(5), ins = S(6), work = S(7), disc = S(8);
  const personal = ids.labels[0] ? ids.onPageOf(ids.labels[0]) : ids;
  const header = lines.map((l) => l.text).join('\n');

  // ---- professional school: the U.S. / Canadian one, else the foreign one ----
  const foreign = !edu.right(L.school, 400) && !!edu.above(L.foreignSchool);
  const school = edu.split(foreign ? L.foreignSchool : L.school)[0] ?? new Form([], [], []);
  const schoolName = foreign ? school.above(L.foreignSchool) : edu.right(L.school, 400);
  const schoolEnd = school.above(L.schoolEnd);

  // ---- latest finished internship / residency: its dates print beside the ticked box ----
  const residencies = edu.all(L.residency).filter((c) => edu.ticked(c)).map((c) => {
    const near = new Form(edu.labels.filter((o) => o.page === c.page && o.y < c.y && o.y >= c.y - 20), edu.values, edu.ticks);
    return ym(near.above(L.jobEnd));
  }).filter((d) => /^\d{4}-\d{2}$/.test(d)).sort();

  const locationNos = [...new Set(all.filter((s) => s.no === '4').map((s) => s.location))].sort((a, b) => a - b);
  // The SSN is passed along so a location's Tax ID that is really the SSN is never kept.
  const ssn = personal.right(L.ssn, 150);
  const practiceLocations = locationNos.flatMap((no) => parseLocation(S(4, all.filter((s) => s.location === no)), no, digitsOnly(ssn ?? '')));
  const licenses = activeLicenses(parseLicenses(ids), today, homeState(practiceLocations));

  // ---- DEA: the registration for the main license's state first, else the first listed ----
  const deas = ids.split(L.deaNumber).filter((d) => d.above(L.deaNumber));
  const dea = deas.find((d) => !!licenses[0]?.state && d.above(L.deaState)?.toUpperCase() === licenses[0].state) ?? deas[0] ?? ids;
  const cds = ids.split(L.cdsNumber).find((d) => d.above(L.cdsNumber));

  const answers = disc.labels.filter((c) => /^\d{1,2}\.$/.test(c.text)).map((c) => disc.yesNo(c)).filter(Boolean);
  const providerType = personal.values.filter((v) => v.x < 150 && personal.labels.some((o) => o.page === v.page && Math.abs(o.y - v.y) <= 3 && o.key.startsWith('associated3digitcode')))
    .map((v) => v.text).join(' ');
  // The specialty can wrap under itself, between its label and the certification dates.
  const sp = spec.first(L.specialty);
  const specialty = sp && spec.values.filter((v) => v.page === sp.page && v.x > sp.x + sp.w - 3 && v.x < sp.x + 120 && v.y <= sp.y + 6 && v.y > sp.y - 20)
    .map((v) => v.text).join(' ');
  const certified = spec.yesNo(L.boardCertified);

  const raw: RawFields = {
    legal_last_name: personal.above(L.lastName), legal_first_name: personal.above(L.firstName), middle_name: personal.above(L.middleName), suffix: personal.above(L.suffix),
    gender: personal.ticked(L.male) ? 'Male' : personal.ticked(L.female) ? 'Female' : '',
    dob: personal.right(L.dob, 150), ssn, individual_npi: ids.above(L.npi),
    degree: school.above(L.schoolDegree) || providerType,
    caqh_id: header.match(STD_APP_HEADER.caqhId)?.[1], caqh_last_attest_date: header.match(STD_APP_HEADER.attestDate)?.[1],
    primary_specialty: specialty, board_certified: certified,
    board_name: spec.right(L.certifyingBoard, 118) ?? '', board_cert_exp: spec.right(L.boardExp, 200) ?? '',
    dea_number: dea.above(L.deaNumber), dea_exp: dea.above(L.deaExp),
    medical_school: schoolName, graduation_year: year(schoolEnd), residency_completion_year: residencies.at(-1)?.slice(0, 4) ?? '',
    adverse_action_disclosed: answers.length ? (answers.includes('Yes') ? 'Yes' : 'No') : undefined,
  };

  const malpracticePolicies = latestPolicies(parsePolicies(ins));
  const gaps = work.split(L.gapStart).map((g) => ({ start: ym(g.above(L.gapStart)), end: ym(g.above(L.gapEnd)), explanation: g.below(L.gapStart) }))
    .filter((g) => g.start || g.explanation);

  const med = { mcare: ids.yesNo(L.medicare), mcaid: ids.yesNo(L.medicaid) };
  const home = personal.address(L.homeStreet);
  const credContact = spec.split(L.lastName)[0];
  const profile: CaqhProfile = {
    provider_type: providerType,
    graduate_type: edu.ticked(L.usGraduate) ? 'US/Canada Graduate' : edu.ticked(L.nonUsGraduate) ? 'Non-US/Canada Graduate' : edu.ticked(L.fifthPathway) ? 'Fifth Pathway Graduate' : '',
    other_names: personal.yesNo(L.otherNames),
    home: { ...home, county: '', country: '' }, mailing: null,
    home_phone: personal.above(L.phone) ?? '', cell_phone: '', correspondence_phone: '', correspondence_fax: personal.right(L.fax, 200) ?? '', email: personal.right(L.homeEmail, 400) ?? '',
    birth_city: personal.above(L.birthCity) ?? '', birth_state: personal.above(L.birthState) ?? '', birth_country: personal.above(L.birthCountry) ?? '',
    us_citizen: '', citizenship_country: '', work_eligible: '', visa_number: '', visa_status: '', upin: ids.above(L.upin) ?? '',
    dea_have: deas.length ? 'Yes' : '', dea_issue_date: iso(dea.above(L.deaIssue)),
    cds_have: cds ? 'Yes' : '',
    cds: cds ? { number: cds.above(L.cdsNumber) ?? '', state: (cds.above(L.cdsState) ?? '').toUpperCase(), issue_date: iso(cds.above(L.cdsIssue)), exp_date: iso(cds.above(L.cdsExp)) } : null,
    dps: null,
    medicare_participating: med.mcare, medicare_number: ids.above(L.medicareNumber) ?? '', medicaid_participating: med.mcaid, medicaid_number: ids.above(L.medicaidNumber) ?? '',
    ecfmg_have: ids.above(L.ecfmgNumber) ? 'Yes' : '', ecfmg_number: ids.above(L.ecfmgNumber) ?? '', ecfmg_issue_date: iso(ids.above(L.ecfmgIssue)),
    education: schoolName ? [{
      ...school.address(L.address), school: schoolName, degree: school.above(L.schoolDegree) ?? '', start: ym(school.above(L.schoolStart)), end: ym(schoolEnd),
      graduation_date: '', completed: school.yesNo(L.schoolCompleted),
    }] : [],
    primary_board: yes(certified) ? { board: raw.board_name ?? '', number: '', initial_date: '', recert_date: '', exp_date: iso(raw.board_cert_exp) } : null,
    directory: { hmo: spec.yesNo('hmo'), ppo: spec.yesNo('ppo'), pos: spec.yesNo('pos') },
    hospital_admitting: hosp.yesNo(L.hospital),
    hospitals: hosp.split(L.hospitalName).map((h) => ({
      ...h.address(), name: h.above(L.hospitalName) ?? '', start: ym(h.above(L.hospitalStart)), end: ym(h.above(L.hospitalEnd)), privileges: h.above(L.privileges) ?? '',
    })).filter((h) => h.name),
    military_served: '', military_active: work.yesNo(L.military), gaps,
    references: work.split(L.lastName).map((b) => ({ ...b.address(), ...b.person(), title: b.above(L.referenceType) ?? '' })).filter((c) => c.name),
    credentialing_contacts: [credContact].flatMap((c) => (c?.person().name ? [{ ...c.address(), ...c.person(), title: '', primary: 'Yes' as const, locations: '' }] : [])),
    // This form numbers its questions differently from the Texas set these answers are keyed by.
    disclosures: {},
  };

  const built = buildProvider(raw, licenses, malpracticePolicies);
  const deaState = (dea.above(L.deaState) ?? '').toUpperCase();
  if (deas.length && deaState) {
    built.provider.dea_state = deaState;
    built.confidence.dea_state = 'parsed';
  }
  return {
    ok: true, ...built, profile, licenses, malpracticePolicies,
    practiceLocations,
    workHistory: attachGaps(parseJobs(work), gaps),
  };
}
