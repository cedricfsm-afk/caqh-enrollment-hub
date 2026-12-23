import { SOURCES, SSN_FULL, TODAY } from './sources';
import type { Mapping, PdfFieldInfo } from './pdf';
import { isTsca, tscaMapping } from './presets/tsca';
import { facilityKey, worksWithoutProvider } from './facility-only';
import { normalize } from './normalize';

export { normalize };

/** Ordered: the first rule whose pattern matches the normalized field name wins. */
const RULES: Array<[RegExp, string]> = [
  // Contracting Contact fields are filled from the credentialing contact.
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\be ?mail\b/, 'location.cred.email'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\bfax\b/, 'location.cred.fax'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\b(phone|telephone)\b/, 'location.cred.phone'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\btitle\b/, 'location.cred.title'],
  [/\b(contracting|credentialing)\b.*\bcontact\b/, 'location.cred.name'],
  [/\bauthori[sz]ed\b.*\bsign(er|ature)?\b.*\btitle\b/, 'location.authorized_signer_title'],
  [/\bauthori[sz]ed\b.*\bsign(er|ature)?\b/, 'location.authorized_signer_name'],
  [/\bethnicity\b/, 'provider.ethnicity'],
  [/\b(handicap|accessib|ada)\b/, 'location.handicap_accessible'],
  [/\blimitation/, 'provider.provider_limitations'],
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
  [/\bplace of birth\b|\bbirth (city|place)\b/, 'caqh.birth_place'],
  [/\b(dob|birth)\b/, 'provider.dob'],
  [/\bcitizenship\b/, 'caqh.citizenship'],
  [/\bhome\b.*\b(address|street)\b/, 'caqh.home.street'],
  [/\bhome\b.*\bphone\b/, 'caqh.home_phone'],
  [/\be ?mail\b/, 'location.service_email'],
  [/\bupin\b/, 'caqh.upin'],
  [/\becfmg\b.*\bnumber\b/, 'caqh.ecfmg_number'],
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

/** "Reference 2 phone" and the like. Without this, a reference's boxes would be offered the clinic's own phone and address. */
const REF_PARTS: Array<[RegExp, string]> = [[/\be ?mail\b/, 'email'], [/\bfax\b/, 'fax'], [/\b(phone|telephone)\b/, 'phone'], [/\bcity\b/, 'city'], [/\bstate\b/, 'state'], [/\b(zip|postal)\b/, 'zip'], [/\b(address|street)\b/, 'street'], [/\bname\b/, 'name']];
function referenceKey(n: string): string | undefined {
  if (!/\breferences?\b/.test(n) || /\breference (number|no|id)\b/.test(n)) return undefined;
  const no = n.match(/\breferences? ?([1-3])\b/)?.[1] ?? n.match(/\b([1-3])$/)?.[1];
  const part = REF_PARTS.find(([re]) => re.test(n))?.[1];
  return no && part ? `caqh.ref.${Number(no) - 1}.${part}` : '';
}

const KNOWN = new Set(SOURCES.map((s) => s.key));
const KIND = new Map(SOURCES.map((s) => [s.key, s.kind]));

/**
 * Suggests a source per field. Never suggests the full SSN: that one must be picked by hand,
 * so an unmasked SSN only lands in a PDF on purpose. `facilityOnly`: no provider is picked, so only the facility's own data is offered.
 */
export function suggestMapping(fields: PdfFieldInfo[], current: Mapping = {}, facilityOnly = false): Mapping {
  const out: Mapping = { ...current };
  // A known form: use its built-in mapping for blank fields first.
  // Its other fields have no CAQH answer, so name guessing is skipped there (it would only add wrong matches).
  const tsca = isTsca(fields);
  if (tsca) for (const [k, v] of Object.entries(tscaMapping(fields))) if (!out[k] && (!facilityOnly || worksWithoutProvider(v))) out[k] = v;
  for (const f of tsca ? [] : fields) {
    if (out[f.name]) continue;
    const n = normalize(f.name);
    const hit = facilityOnly ? facilityKey(f.name) : referenceKey(n) ?? RULES.find(([re]) => re.test(n))?.[1];
    // A tick box only takes a Yes/No source.
    const box = f.type === 'checkbox' || f.type === 'radio';
    if (hit && hit !== SSN_FULL && KNOWN.has(hit) && (!box || KIND.get(hit) === 'yesno')) out[f.name] = hit;
  }
  // Belt and braces: the full SSN is only ever mapped by hand.
  for (const [k, v] of Object.entries(out)) if (v.split('=')[0] === SSN_FULL && current[k] !== v) out[k] = '';
  return out;
}
