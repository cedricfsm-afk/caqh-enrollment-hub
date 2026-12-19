import { SOURCES, SSN_FULL, TODAY } from './sources';
import type { Mapping, PdfFieldInfo } from './pdf';

/** Ordered: the first rule whose pattern matches the normalized field name wins. */
const RULES: Array<[RegExp, string]> = [
  [/\b(group|org|organization|billing|practice)\b.*\bnpi\b|\bnpi\b.*\b(group|type 2|org)\b/, 'location.group_npi'],
  [/\bnpi\b/, 'provider.individual_npi'],
  [/\b(tin|ein|fein|tax id|taxpayer|tax identification)\b/, 'location.ein_tin'],
  [/\bcaqh\b/, 'provider.caqh_id'],
  [/\bdea\b.*\b(exp|expiration)\b/, 'provider.dea_exp'],
  [/\bdea\b/, 'provider.dea_number'],
  [/\blicen[cs]e\b.*\b(exp|expiration)\b/, 'provider.primary_license_exp'],
  [/\blicen[cs]e\b.*\b(eff|effective|issue)\b/, 'provider.primary_license_effective'],
  [/\blicen[cs]e\b.*\bstate\b/, 'provider.primary_license_state'],
  [/\blicen[cs]e\b/, 'provider.primary_license_number'],
  [/\bmalpractice\b.*\b(exp|expiration)\b/, 'provider.malpractice_exp'],
  [/\b(malpractice|liability)\b.*\b(carrier|insurer|company)\b/, 'provider.malpractice_carrier'],
  [/\bpolicy\b/, 'provider.malpractice_policy_no'],
  [/\bboard\b.*\b(exp|expiration)\b/, 'provider.board_cert_exp'],
  [/\bboard\b/, 'provider.board_name'],
  [/\btaxonomy\b/, 'provider.taxonomy_primary'],
  [/\bspecialty\b/, 'provider.primary_specialty'],
  [/\bptan\b/, 'provider.ptan_medicare'],
  [/\b(tpi|api)\b/, 'provider.medicaid_tpi_api'],
  [/\bmedicaid\b/, 'provider.medicaid_id'],
  [/\b(dob|birth)\b/, 'provider.dob'],
  [/\b(gender|sex)\b/, 'provider.gender'],
  [/\b(degree|credential|title)\b/, 'provider.degree'],
  [/\b(group|practice|clinic|organization|business)\b.*\bname\b|\bdba\b/, 'location.group_name'],
  [/\b(last|surname|family)\b/, 'provider.legal_last_name'],
  [/\bfirst\b/, 'provider.legal_first_name'],
  [/\b(middle|mi)\b/, 'provider.middle_name'],
  [/\bsuffix\b/, 'provider.suffix'],
  [/\b(provider|practitioner|physician)\b.*\bname\b|^name$|\bfull name\b/, 'provider.full_name'],
  [/\bcity\b/, 'location.service_city'],
  [/\bstate\b/, 'location.service_state'],
  [/\b(zip|postal)\b/, 'location.service_zip'],
  [/\bcounty\b/, 'location.service_county'],
  [/\bfax\b/, 'location.service_fax'],
  [/\b(phone|telephone)\b/, 'location.service_phone'],
  [/\b(address|street)\b.*\b2\b|\bsuite\b/, 'location.service_address_2'],
  [/\b(address|street)\b/, 'location.service_address_1'],
  [/\bclia\b/, 'location.clia_number'],
  [/\bhours\b/, 'assignment.office_hours'],
  [/\b(accepting|new patients)\b/, 'assignment.accepting_new_patients'],
  [/\b(effective)\b/, 'assignment.location_effective_date'],
  [/\blanguage/, 'provider.languages'],
  [/\b(date|signed date|today)\b/, TODAY],
];

/** Splits camelCase, snake_case, dotted names into lower-case words. */
export const normalize = (name: string): string =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase();

const KNOWN = new Set(SOURCES.map((s) => s.key));

/**
 * Suggests a source per field. Never suggests the full SSN: that one must be picked by hand,
 * so an unmasked SSN only lands in a PDF on purpose.
 */
export function suggestMapping(fields: PdfFieldInfo[], current: Mapping = {}): Mapping {
  const out: Mapping = { ...current };
  for (const f of fields) {
    if (out[f.name]) continue;
    const n = normalize(f.name);
    const hit = RULES.find(([re]) => re.test(n))?.[1];
    if (hit && hit !== SSN_FULL && KNOWN.has(hit)) out[f.name] = hit;
  }
  return out;
}
