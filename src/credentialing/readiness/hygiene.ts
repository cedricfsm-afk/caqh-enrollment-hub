import type { Location, Provider } from '../../core/model/types';
import { isValidNpi } from '../../core/validation/npi';
import type { Finding } from './types';

const B = (rule: string, message: string, fix: string): Finding => ({ severity: 'BLOCKER', rule, message, fix });
const W = (rule: string, message: string, fix: string): Finding => ({ severity: 'WARN', rule, message, fix });

const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|pob\s+\d)/i;
export const isPoBox = (addr: string): boolean => PO_BOX.test(addr.trim());

const US_STATES = new Set(
  ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK '
    + 'OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI GU AS MP').split(' '),
);
export const isValidState = (s: string): boolean => US_STATES.has(s.trim().toUpperCase());
export const isValidZip = (z: string): boolean => /^\d{5}(-\d{4})?$/.test(z.trim());

const ABBR: Record<string, string> = {
  STREET: 'ST', AVENUE: 'AVE', BOULEVARD: 'BLVD', PARKWAY: 'PKWY', DRIVE: 'DR', ROAD: 'RD', LANE: 'LN',
  COURT: 'CT', CIRCLE: 'CIR', HIGHWAY: 'HWY', FREEWAY: 'FWY', PLACE: 'PL', TRAIL: 'TRL', SQUARE: 'SQ',
  SUITE: 'STE', BUILDING: 'BLDG', FLOOR: 'FL', APARTMENT: 'APT', NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
  NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW', '#': 'STE',
};

/** Uppercase, strip punctuation, USPS-style abbreviations. "1200 Example Parkway, Suite 210" → "1200 EXAMPLE PKWY STE 210". */
export function normalizeAddress(...parts: string[]): string {
  return parts.join(' ').toUpperCase().replace(/#/g, ' # ').replace(/[.,]/g, ' ').split(/\s+/)
    .filter(Boolean).map((w) => ABBR[w] ?? w).join(' ');
}
const zip5 = (z: string) => z.trim().slice(0, 5);

/** Same street line + city + ZIP5 after normalization. Suite (address_2) is ignored. */
export function sameAddress(a: { a1: string; city: string; zip: string }, b: { a1: string; city: string; zip: string }): boolean {
  return normalizeAddress(a.a1) === normalizeAddress(b.a1)
    && normalizeAddress(a.city) === normalizeAddress(b.city) && zip5(a.zip) === zip5(b.zip);
}

const blank = (s: string | undefined) => !String(s ?? '').trim();

/** Month index for YYYY-MM or YYYY-MM-DD; 'Present' → null. */
export const monthIndex = (s: string): number | null => {
  const m = s.match(/^(\d{4})-(\d{2})/);
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
};

export function npiFindings(p: Provider, l: Location): Finding[] {
  const out: Finding[] = [];
  if (blank(p.individual_npi)) out.push(B('npi.individual.blank', 'Individual NPI is blank.', 'Enter the 10-digit NPI in IDs & CAQH.'));
  else if (!isValidNpi(p.individual_npi.trim())) out.push(B('npi.individual.invalid', `Individual NPI ${p.individual_npi} fails the 10-digit / Luhn check.`, 'Re-check the NPI against NPPES and fix it in IDs & CAQH.'));
  if (blank(l.group_npi)) out.push(B('npi.group.blank', 'Group NPI is blank on this location.', 'Edit the location and enter the group (Type 2) NPI.'));
  else if (!isValidNpi(l.group_npi.trim())) out.push(B('npi.group.invalid', `Group NPI ${l.group_npi} fails the 10-digit / Luhn check.`, 'Edit the location and fix the group NPI.'));
  if (!blank(p.individual_npi) && p.individual_npi.trim() === l.group_npi.trim()) {
    out.push(W('npi.same', 'Individual NPI and group NPI are the same number.', 'Use the Type 1 NPI for the provider and the Type 2 NPI for the group.'));
  }
  return out;
}

export function locationFindings(l: Location): Finding[] {
  const out: Finding[] = [];
  if (isPoBox(l.service_address_1)) out.push(B('addr.service.pobox', 'Service address is a PO Box.', 'Payers need a physical street address for the service location.'));
  if (l.billing_address_same === 'Yes' && !blank(l.billing_address_1)
    && !sameAddress({ a1: l.service_address_1, city: l.service_city, zip: l.service_zip }, { a1: l.billing_address_1, city: l.billing_city, zip: l.billing_zip })) {
    out.push(W('addr.billing.mismatch', '"Billing same as service" is Yes, but the billing address is different.', 'Set Billing same to No, or make the billing address match.'));
  }
  const states: Array<[string, string]> = [['service', l.service_state]];
  const zips: Array<[string, string]> = [['service', l.service_zip]];
  if (l.billing_address_same !== 'Yes') { states.push(['billing', l.billing_state]); zips.push(['billing', l.billing_zip]); }
  states.push(['correspondence', l.correspondence_state], ['pay-to', l.payto_state]);
  zips.push(['correspondence', l.correspondence_zip], ['pay-to', l.payto_zip]);
  for (const [k, s] of states) {
    if ((k === 'service' || !blank(s)) && !isValidState(s)) out.push(W(`addr.${k}.state`, `${cap(k)} state "${s}" is not a valid 2-letter state.`, 'Use a 2-letter code like TX.'));
  }
  for (const [k, z] of zips) {
    if ((k === 'service' || !blank(z)) && !isValidZip(z)) out.push(W(`addr.${k}.zip`, `${cap(k)} ZIP "${z}" is not 5 or 9 digits.`, 'Use 12345 or 12345-6789.'));
  }
  return out;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** The provider's CAQH practice snapshot should include this location's address. */
export function caqhAddressFindings(p: Provider, l: Location): Finding[] {
  if (!p.caqh_practice_locations.length || blank(l.service_address_1)) return [];
  const hit = p.caqh_practice_locations.some((c) =>
    sameAddress({ a1: c.address_1, city: c.city, zip: c.zip }, { a1: l.service_address_1, city: l.service_city, zip: l.service_zip }));
  return hit ? [] : [W('addr.caqh.mismatch', 'This location\'s address is not in the provider\'s CAQH practice locations.', 'Update the practice location in CAQH and re-attest, or fix the location address here.')];
}

export function dateFindings(p: Provider, today: string): Finding[] {
  const out: Finding[] = [];
  if (p.primary_license_effective && p.primary_license_exp && p.primary_license_effective > p.primary_license_exp) {
    out.push(W('date.license.inverted', 'License effective date is after its expiration date.', 'Fix the license dates in Main license & DEA.'));
  }
  if (p.dob && p.dob > today) out.push(W('date.dob.future', 'Date of birth is in the future.', 'Fix the date of birth in Identity.'));
  for (const w of p.work_history) {
    const s = monthIndex(w.start_date);
    const e = monthIndex(w.end_date);
    if (s !== null && e !== null && s > e) {
      out.push(W(`date.work.inverted.${w.id}`, `Work history "${w.organization || 'untitled'}" ends before it starts.`, 'Fix the start / end months in Work history.'));
    }
  }
  return out;
}

/** All data-hygiene checks for one provider at one location. */
export function hygieneFindings(p: Provider, l: Location, today: string): Finding[] {
  return [...npiFindings(p, l), ...locationFindings(l), ...caqhAddressFindings(p, l), ...dateFindings(p, today)];
}
