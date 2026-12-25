import { normalize } from './normalize';
import { splitKey, TODAY } from './sources';
import type { Matches } from './auto-match';

/** Location sources that only have a value when a provider is picked too. */
const NEEDS_PROVIDER = new Set(['location.practicing_here', 'location.accepting_new', 'location.phone_coverage', 'location.billing_company']);

/** True for a source a form can use with no provider picked. */
export const worksWithoutProvider = (key: string): boolean => {
  const { base } = splitKey(key);
  return base === TODAY || base.startsWith('const:') || (base.startsWith('location.') && !NEEDS_PROVIDER.has(base));
};

const NONE = '';

/**
 * Box name → source for a form that a facility or group files as itself, where "NPI", "License" and "Medicaid ID"
 * mean the facility's own. The first match wins. A person's details are left blank, never guessed.
 */
const RULES: Array<[RegExp, string]> = [
  [/\b(ssn|social security|birth|dob|gender|caqh|dea|citizenship|spouse|maiden|surname|references?|emergency|admitting|privileges|affiliation)\b|\bhome (address|street|city|state|zip|phone|telephone|fax|e ?mail)\b/, NONE],
  [/\b(first|last|middle|given)( name| initial)?$|\b(first|last|middle|given) (name|initial)\b|\bmi$|\bsuffix\b/, NONE],
  [/\b(owners?|ownership|managing|officer|director|administrator|supervis\w*|subcontractor|partner|shareholder)\b/, NONE],
  [/\b(bank|account|routing|financial institution|clearinghouse|vendor|employer|previous|former|prior)\b/, NONE],
  [/\b(individual|rendering|type 1|additional|secondary)\b|\b(location|site|facility) [2-9]\b/, NONE],
  [/\b(incorporat\w*|formation|established)\b/, NONE],

  [/\b(contracting|credentialing|contact)\b.*\be ?mail\b/, 'location.cred.email'],
  [/\b(contracting|credentialing|contact)\b.*\bfax\b/, 'location.cred.fax'],
  [/\b(contracting|credentialing|contact)\b.*\b(phone|telephone)\b/, 'location.cred.phone'],
  [/\b(contracting|credentialing|contact)\b.*\b(title|position)\b/, 'location.cred.title'],
  [/\b(contracting|credentialing|contact)\b.*\b(address|street|city|state|zip|zipcode|date)\b/, NONE],
  [/\b(contracting|credentialing) contact\b|\bcontact (person|name)\b|\bcontact$/, 'location.cred.name'],
  [/\boffice manager\b.*\be ?mail\b/, 'location.office_manager_email'],
  [/\boffice manager\b.*\bfax\b/, 'location.office_manager_fax'],
  [/\boffice manager\b.*\b(phone|telephone)\b/, 'location.office_manager_phone'],
  [/\boffice manager\b/, 'location.office_manager_name'],

  [/\b(sign\w*|today s?)\b.*\bdate\b|\bdate\b.*\b(sign\w*|today)\b|^date$/, TODAY],
  [/\bauthori[sz]ed\b.*\b(phone|telephone|fax|e ?mail|address)\b/, NONE],
  [/\bauthori[sz]ed\b.*\b(sign(er|ature|atory)?|representative|official)\b.*\btitle\b|\bsigner title\b/, 'location.authorized_signer_title'],
  [/\bauthori[sz]ed\b.*\b(sign(er|atory)|representative|official)\b|\bsigner name\b/, 'location.authorized_signer_name'],
  [/\bsign(ed|er|ature|atory)?\b/, NONE],

  [/\b(legal|registered|w ?9)\b.*\bname\b/, 'location.group_name'],
  [/\b(dba|doing business as)\b/, 'location.dba_name'],
  [/\bnpi\b/, 'location.group_npi'],
  [/\b(tin|ein|fein|tax id|taxpayer|tax identification|federal tax)\b/, 'location.ein_tin'],

  [/\blicen[cs](e|ure|ing)\b.*\b(exp|expires|expiration)\b/, 'location.group_license_exp_date'],
  [/\blicen[cs](e|ure|ing)\b.*\b(eff|effective|issue|issued)\b/, 'location.group_license_effective_date'],
  [/\blicen[cs](e|ure|ing)\b.*\btype\b/, 'location.group_license_type'],
  [/\blicen[cs](e|ure|ing)\b.*\bstate\b|\bstate of licen[cs](e|ure)\b/, 'location.group_license_state'],
  [/\blicen[cs]e\b/, 'location.group_license_number'],
  [/\b(malpractice|liability|policy)\b.*\b(exp|expires|expiration)\b/, 'location.group_malpractice_exp_date'],
  [/\b(malpractice|liability|policy)\b.*\b(eff|effective)\b/, 'location.group_malpractice_effective_date'],
  [/\b(malpractice|liability|policy)\b.*\baggregate\b/, 'location.group_malpractice_aggregate'],
  [/\b(malpractice|liability|policy)\b.*\b(claim|occurrence)\b/, 'location.group_malpractice_per_claim'],
  [/\b(malpractice|liability)\b.*\b(phone|fax|address|city|state|zip|e ?mail)\b/, NONE],
  [/\b(malpractice|liability)\b.*\b(carrier|insurer|company|name)\b/, 'location.group_malpractice_carrier'],
  [/\bpolicy\b.*\b(number|no)\b|\b(malpractice|liability)\b.*\bpolicy\b/, 'location.group_malpractice_policy_no'],
  [/\brevalidation\b/, 'location.medicare_revalidation_due'],
  [/\b(medicare|medicaid|ptan|clia)\b.*\b(date|state|effective|exp|expiration)\b/, NONE],
  [/\b(ptan|medicare)\b/, 'location.group_medicare_number'],
  [/\bmedicaid\b/, 'location.group_medicaid_number'],
  [/\bclia\b/, 'location.clia_number'],

  [/\b(mailing|correspondence|notification|billing|pay ?to|remit\w*)\b.*\b(address 2|line 2|suite|phone|telephone|fax|e ?mail|county|name)\b/, NONE],
  [/\bbilling\b.*\bsame\b/, 'location.billing_address_same'],
  [/\b(mailing|correspondence|notification)\b.*\bsame\b/, 'location.correspondence_address_same'],
  ...([['billing', 'billing'], ['(?:mailing|correspondence|notification)', 'correspondence'], ['(?:pay ?to|remit\\w*)', 'payto']] as const).flatMap(([word, field]): Array<[RegExp, string]> => [
    [new RegExp(`\\b${word}\\b.*\\bcity\\b`), `location.${field}_city`],
    [new RegExp(`\\b${word}\\b.*\\bstate\\b`), `location.${field}_state`],
    [new RegExp(`\\b${word}\\b.*\\b(zip|zipcode|postal)\\b`), `location.${field}_zip`],
    [new RegExp(`\\b${word}\\b.*\\b(address|street)\\b`), `location.${field}_address_1`],
    [new RegExp(`\\b${word}\\b`), NONE],
  ]),

  [/\bafter hours\b/, 'location.after_hours_access'],
  [/\bhours\b/, 'location.schedule'],
  [/\b(handicap\w*|accessib\w*|ada|disabilities act)\b/, 'location.handicap_accessible'],
  [/\bcultural competency\b/, 'location.cultural_competency'],
  [/\blimitations?\b/, 'location.practice_limitations'],
  [/\blanguages?\b/, 'location.languages'],
  [/\b(group|practice|facility|organization|provider|entity) type\b|\btype of (group|practice|facility|organization|provider|entity)\b/, 'location.group_type'],
  [/\b(location|site) name\b/, 'location.service_location_name'],
  [/\b(group|practice|clinic|organization|business|facility|hospital|agency|entity|company|provider|corporate) name\b|\bname of (the )?(group|practice|clinic|organization|business|facility|hospital|agency|entity|company|provider)\b/, 'location.group_name'],

  [/\be ?mail\b/, 'location.service_email'],
  [/\bfax\b/, 'location.service_fax'],
  [/\b(phone|telephone)\b/, 'location.service_phone'],
  [/\bcity\b/, 'location.service_city'],
  [/\bstate\b/, 'location.service_state'],
  [/\b(zip|zipcode|postal)\b/, 'location.service_zip'],
  [/\bcounty\b/, 'location.service_county'],
  [/\b(address|street)( line)? 2\b|\bsuite\b/, 'location.service_address_2'],
  [/\b(address|street)\b/, 'location.service_address_1'],
];

/** The facility's own value for a box, or '' when nothing fits. */
export function facilityKey(name: string): string {
  const n = normalize(name);
  return RULES.find(([re]) => re.test(n))?.[1] ?? NONE;
}

/** One way of matching a form: for providers, or for a facility alone. Each is saved as its own template. */
interface Side extends Matches { template_id?: string; name: string }
export interface TwoSided extends Side {
  facilityOnly: boolean;
  /** The matches of the other way, kept so switching back loses nothing. */
  other?: Side;
}

/** Switches an open form between "for providers" and "facility only". */
export function flipSide<D extends TwoSided>(d: D, rematch: (m: Matches, facilityOnly: boolean) => Matches): D {
  const now: Side = { template_id: d.template_id, name: d.name, mapping: d.mapping, auto: d.auto, left_blank: d.left_blank };
  const facilityOnly = !d.facilityOnly;
  let side = d.other;
  if (!side) {
    // Hand-made choices carry over where they still make sense; the app's own are made again.
    const mapping = Object.fromEntries(Object.entries(d.mapping).map(([box, key]) => [box, d.auto.includes(box) || (facilityOnly && !worksWithoutProvider(key)) ? '' : key]));
    side = { template_id: undefined, name: d.name, ...rematch({ mapping, auto: [], left_blank: d.left_blank }, facilityOnly) };
  }
  // Saving one way must not look like, or replace, the template saved the other way.
  if (!side.template_id && now.template_id && side.name === now.name) side = { ...side, name: `${side.name} (${facilityOnly ? 'facility' : 'providers'})` };
  return { ...d, ...side, facilityOnly, other: now };
}
