import type { Provider, StateRegistration } from './types';

/**
 * States (and DC) where a prescriber needs a state controlled-substance registration on top of the DEA one.
 * Two independent lists agreed on these 23 when checked 12-23-2026. Texas ended its own in 2016.
 * Virginia and West Virginia register only people who sell or dispense, so they are left out.
 */
export const CDS_STATES: ReadonlySet<string> = new Set(
  'AL CT DE DC HI ID IL IN IA LA MD MA MI MO NV NJ NM OK RI SC SD UT WY'.split(' '),
);

export const cleanState = (s: string | undefined): string => (s ?? '').trim().toUpperCase();

export interface LicenseView {
  state: string;
  number: string;
  type: string;
  issue_date: string;
  exp_date: string;
  compact: boolean;
  /** The one kept in the primary_license_* fields. */
  main: boolean;
}

/** Every license: the main one first, then the others. */
export function licensesOf(p: Provider): LicenseView[] {
  const no = p.primary_license_number.trim();
  const rows = p.licenses ?? [];
  const isMain = (l: { state: string; number: string }) => l.number.trim().toUpperCase() === no.toUpperCase() && (!cleanState(l.state) || !cleanState(p.primary_license_state) || cleanState(l.state) === cleanState(p.primary_license_state));
  const twin = no ? rows.find(isMain) : undefined;
  const main: LicenseView[] = no ? [{
    state: cleanState(p.primary_license_state) || cleanState(twin?.state), number: no, type: twin?.type ?? '', issue_date: p.primary_license_effective,
    exp_date: p.primary_license_exp, compact: twin?.compact === 'Yes', main: true,
  }] : [];
  return [...main, ...rows.filter((l) => l.number.trim() && l !== twin && !(no && isMain(l))).map((l) => ({
    state: cleanState(l.state), number: l.number.trim(), type: l.type, issue_date: l.issue_date, exp_date: l.exp_date,
    compact: l.compact === 'Yes', main: false,
  }))];
}

const isRn = (l: LicenseView) => /^(RN|LVN|LPN)$/i.test(l.type.trim());

/**
 * The license to use at a location in `state`: the main one when it is for that state, else the best other one
 * there (an RN license only when nothing else fits, then the latest to expire). With no state given, the main one.
 */
export function licenseFor(p: Provider, state: string): LicenseView | null {
  const all = licensesOf(p);
  const st = cleanState(state);
  if (!st) return all[0] ?? null;
  const here = all.filter((l) => l.state === st);
  if (here.length) {
    return here.find((l) => l.main) ?? [...here].sort((a, b) => Number(isRn(a)) - Number(isRn(b)) || b.exp_date.localeCompare(a.exp_date))[0];
  }
  // An unlabeled main license can't be ruled out.
  return all.find((l) => l.main && !l.state) ?? null;
}

/** A multistate license that may cover a state with no license of its own. */
export const compactLicense = (p: Provider): LicenseView | null => licensesOf(p).find((l) => l.compact) ?? null;

/** False for no DEA number, "Exempt" and "N/A". */
export const deaApplies = (p: Provider): boolean => !!p.dea_number.trim() && !/^(exempt|n\/?a|none)$/i.test(p.dea_number.trim());

export const MAIN_DEA = 'main';
/** Main DEA registration first, then the other states'. */
export function deaList(p: Provider): StateRegistration[] {
  const main = deaApplies(p) ? [{ id: MAIN_DEA, state: cleanState(p.dea_state), number: p.dea_number.trim(), exp_date: p.dea_exp }] : [];
  return [...main, ...(p.dea_registrations ?? []).filter((r) => r.number.trim())];
}

/** DEA registration for a state. A main one with no state recorded counts as a fit. */
export function deaFor(p: Provider, state: string): StateRegistration | null {
  const all = deaList(p);
  const st = cleanState(state);
  if (!st) return all[0] ?? null;
  return all.find((r) => cleanState(r.state) === st) ?? all.find((r) => r.id === MAIN_DEA && !r.state) ?? null;
}

export const CAQH_CDS = 'caqh';
/** State registrations. Until someone edits the list, it is the one from the CAQH import. */
export function cdsList(p: Provider): StateRegistration[] {
  if (p.cds_registrations) return p.cds_registrations;
  const c = p.caqh_profile?.cds;
  return c?.number ? [{ id: CAQH_CDS, state: cleanState(c.state), number: c.number, exp_date: c.exp_date }] : [];
}
export const cdsFor = (p: Provider, state: string): StateRegistration | null =>
  cdsList(p).find((r) => cleanState(r.state) === cleanState(state)) ?? null;

/** Adds the registration from a new CAQH import to an edited list, or updates its date. */
export function withCaqhCds(list: StateRegistration[] | undefined, c: NonNullable<Provider['caqh_profile']>['cds'], id: string): StateRegistration[] | undefined {
  if (!list || !c?.number) return list;
  const same = (r: StateRegistration) => r.number.trim().toUpperCase() === c.number.trim().toUpperCase();
  if (list.some(same)) return list.map((r) => (same(r) && c.exp_date ? { ...r, exp_date: c.exp_date } : r));
  return [...list, { id, state: cleanState(c.state), number: c.number, exp_date: c.exp_date }];
}

/**
 * The provider as a form for `state` should see them: license and DEA fields hold that state's numbers.
 * When there is none for the state, the main ones stay (their state is printed next to them).
 */
export function forState(p: Provider, state: string | undefined): Provider {
  const st = cleanState(state);
  if (!st) return p;
  const lic = licenseFor(p, st);
  const dea = deaFor(p, st);
  if ((!lic || lic.main) && (!dea || dea.id === MAIN_DEA)) return p;
  return {
    ...p,
    ...(lic && !lic.main ? { primary_license_state: lic.state, primary_license_number: lic.number, primary_license_effective: lic.issue_date, primary_license_exp: lic.exp_date } : {}),
    ...(dea && dea.id !== MAIN_DEA ? { dea_state: dea.state, dea_number: dea.number, dea_exp: dea.exp_date } : {}),
  };
}
