import type { ChecklistItem, FacilityType } from './types';

/*
 * Starting lists for facilities that enroll as organizations. As with provider types, "required" holds what
 * payers ask of nearly every facility of the kind; what turns on the state, the payer or the services is
 * "if_applies". Users edit these lists. Ids start with "fac_", so they never clash with provider types.
 */
const req = (...docs: string[]): ChecklistItem[] => docs.map((doc) => ({ doc, need: 'required' }));
const maybe = (...docs: string[]): ChecklistItem[] => docs.map((doc) => ({ doc, need: 'if_applies' }));

const LICENSE = 'Facility State License';
/** Payers take either one. With neither, they usually visit the site. */
const SURVEY = 'Accreditation Certificate or State/CMS Survey';
const CLIA = 'CLIA Certificate';
const START = req('W-9', '5%+ Ownership Disclosure', 'Professional Liability COI', 'General Liability COI');
const END = maybe('IRS CP-575/147C', 'EFT / Voided Check', 'Medicare Approval Letter', 'Medicaid Approval Letter');

const A = 'CMS-855A', B = 'CMS-855B', S = 'CMS-855S';
const f = (id: string, label: string, medicare: string, ...items: ChecklistItem[][]): FacilityType => ({ id: `fac_${id}`, label, medicare, items: [...items.flat(), ...START, ...END] });

export const FACILITY_TYPES: FacilityType[] = [
  f('hospital', 'Hospital', A, req(LICENSE, SURVEY), maybe(CLIA, 'DEA Certificate', 'Pharmacy License')),
  f('asc', 'Surgery center (ASC)', B, req(LICENSE, SURVEY), maybe(CLIA, 'DEA Certificate')),
  f('home_health', 'Home health agency', A, req(LICENSE, SURVEY), maybe(CLIA)),
  f('hospice', 'Hospice', A, req(LICENSE, SURVEY)),
  f('snf', 'Nursing home (SNF)', A, req(LICENSE, SURVEY), maybe(CLIA)),
  f('dialysis', 'Dialysis center', A, req(SURVEY), maybe(LICENSE, CLIA)),
  { ...f('lab', 'Laboratory', B, req(CLIA), maybe(LICENSE, 'Accreditation Certificate')), clia: true },
  f('dme', 'Medical equipment supplier (DME)', S, req('DMEPOS Accreditation Certificate'), maybe(LICENSE, 'Surety Bond')),
  f('pharmacy', 'Pharmacy', `${B} or ${S}, by what it bills`, req('Pharmacy License', 'DEA Certificate', 'NCPDP Number'), maybe('DMEPOS Accreditation Certificate', CLIA)),
  f('fqhc', 'Community health center (FQHC)', A, req('HRSA Grant or Look-Alike Letter'), maybe(LICENSE, SURVEY, CLIA, 'Staff Roster')),
  f('rhc', 'Rural health clinic (RHC)', A, req(SURVEY), maybe(LICENSE, CLIA, 'Staff Roster')),
  f('behavioral', 'Mental health or substance use center', `${A} for a community mental health center, otherwise ${B}`, req(LICENSE), maybe(SURVEY, 'Staff Roster', 'DEA Certificate', CLIA)),
  f('imaging', 'Imaging or testing center (IDTF)', B, maybe(LICENSE, 'Accreditation Certificate', 'X-Ray / Radiation Registration')),
  f('clinic', 'Clinic or group practice', B, maybe(LICENSE, CLIA, 'Staff Roster')),
  f('other', 'Other facility', 'Ask Medicare which form applies', maybe(LICENSE, SURVEY, CLIA)),
];

/** From the Facility/Group type box. Only ever offered, never applied. */
export function guessFacility(groupType = ''): string | null {
  const t = groupType.trim();
  if (/\bFQHC\b/i.test(t)) return 'fac_fqhc';
  if (/\bRHC\b|rural health/i.test(t)) return 'fac_rhc';
  return null;
}
