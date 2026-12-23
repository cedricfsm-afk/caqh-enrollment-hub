import { SSN_FULL } from '../pdfform/sources';
import { normalize, suggestMapping } from '../pdfform/suggest';
import { facilityKey } from '../pdfform/facility-only';
import { wantsYN, type Column } from './detect';
import { sheetSourceByKey } from './sources';

const NONE = '';

/** Spreadsheet headers are long sentences; these run before the PDF rules. Order matters. */
const RULES: Array<[RegExp, string]> = [
  [/\b(social security|ssn)\b/, NONE], // full SSN is never suggested
  [/\bethnicity\b/, 'provider.ethnicity'],
  [/\bsupervis|\badmitting\b|\bsub specialty\b|\bcomments?\b|\bnotes?\b|\bnetwork\b/, NONE],
  [/\bipa\b|\bpho\b|\bfqhc\b|\bcmhc\b|\brhc\b|\bcsa\b|\bhealth system\b|\bplanned parenthood\b|\bindian health\b/, NONE],
  // Contracting and credentialing contact columns both read the location's credentialing contact.
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\bemail\b|\bcontact\b.*\b(contracting|credentialing)\b.*\bemail\b/, 'location.cred.email'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\b(phone|telephone)\b/, 'location.cred.phone'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\bfax\b/, 'location.cred.fax'],
  [/\b(contracting|credentialing)\b.*\bcontact\b.*\b(title|position)\b/, 'location.cred.title'],
  [/\b(contracting|credentialing)\b.*\bcontact\b/, 'location.cred.name'],
  [/\b(contact|credentialing)\b.*\bemail\b/, 'location.office_manager_email'],
  [/\b(contact|credentialing)\b.*\b(phone|telephone)\b/, 'location.office_manager_phone'],
  [/\b(contact|credentialing)\b.*\bfax\b/, 'location.office_manager_fax'],
  [/\b(contact|credentialing)\b.*\b(title|position)\b/, NONE],
  [/\b(contact|credentialing)\b/, 'location.office_manager_name'],
  [/\b(notification|correspondence|mailing)\b.*\b(suite|address 2|phone|telephone|fax|email)\b/, NONE],
  [/\b(notification|correspondence|mailing)\b.*\bsame\b|\bphysical address as correspondence\b/, 'location.correspondence_address_same'],
  [/\b(notification|correspondence|mailing)\b.*\bcity\b/, 'location.correspondence_city'],
  [/\b(notification|correspondence|mailing)\b.*\bstate\b/, 'location.correspondence_state'],
  [/\b(notification|correspondence|mailing)\b.*\b(zip|zipcode|postal)\b/, 'location.correspondence_zip'],
  [/\b(notification|correspondence|mailing)\b.*\b(address|street)\b/, 'location.correspondence_address_1'],
  [/\b(notification|correspondence|mailing)\b/, NONE],
  [/\bbilling\b.*\bcity\b/, 'location.billing_city'],
  [/\bbilling\b.*\bstate\b/, 'location.billing_state'],
  [/\bbilling\b.*\b(zip|zipcode|postal)\b/, 'location.billing_zip'],
  [/\bbilling\b.*\b(address|street)\b/, 'location.billing_address_1'],
  [/\b(pay to|payto|remit)\b.*\bcity\b/, 'location.payto_city'],
  [/\b(pay to|payto|remit)\b.*\bstate\b/, 'location.payto_state'],
  [/\b(pay to|payto|remit)\b.*\b(zip|zipcode|postal)\b/, 'location.payto_zip'],
  [/\b(pay to|payto|remit)\b.*\b(address|street)\b/, 'location.payto_address_1'],
  [/\blocation designation\b|\bprimary or secondary\b/, 'assignment.location_designation'],
  [/\bprimary location\b/, 'assignment.is_primary_location'],
  [/\bprimary care\b|\bas pcp\b/, 'provider.is_pcp'],
  [/\bspecialty care\b|\bas specialist\b/, 'provider.is_specialist'],
  [/\bboard certified\b/, 'provider.board_certified'],
  [/\bhospital privileges\b.*\bnpi\b|\bhospital privileges [2-9]\b/, NONE],
  [/\bif yes\b/, NONE],
  [/\bhospital privileges\b|\bhospital affiliation\b/, 'provider.hospital_affiliation'],
  [/\b(hospital|facility)\b/, NONE],
  [/\bmedical (college|school)\b.*\bname\b/, 'provider.medical_school'],
  [/\bmedical (college|school)\b|\bresidency\b/, NONE],
  [/\bgroup\b.*\bmedicare\b/, 'location.group_medicare_number'],
  [/\bgroup\b.*\bmedicaid\b/, 'location.group_medicaid_number'],
  [/\bmedicare\b/, 'provider.ptan_medicare'],
  [/\bappointment phone\b|\bscheduling\b/, NONE],
  [/\btelemedicine only\b|\btelemedicine services only\b|\btelemedicine\b.*\bonly\b/, NONE],
  [/\btelemedicine\b|\btelehealth\b/, 'provider.telehealth_available'],
  [/\bcultural competency\b/, 'location.cultural_competency'],
  [/\bdisabilities act\b|^ada$|\bhandicap\b/, 'location.handicap_accessible'],
  [/\bada\b|\baccessib/, 'location.handicap_accessible'],
  [/\blimitation/, 'provider.provider_limitations'],
  [/\bzipcode\b/, 'location.service_zip'],
  [/\bmiddle initial\b|^mi$/, 'provider.middle_initial'],
  [/\b(professional title|professional suffix)\b/, 'provider.degree'],
  [/\bemail\b/, 'location.service_email'],
  [/\b(suite|street suite)\b/, 'location.service_address_2'],
  [/\b(job title|position)\b/, NONE],
  [/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|24 7|closing time|opening time)\b/, NONE],
];

/**
 * Suggests a source per column, by header text. Columns that already have a choice are kept.
 * Never suggests the full SSN. A Y/N column only gets a yes/no source.
 * `facilityOnly`: no provider is picked, so only the facility's own data is offered.
 */
export function suggestColumns(cols: Column[], current: Record<string, string> = {}, facilityOnly = false): Record<string, string> {
  const out: Record<string, string> = { ...current };
  for (const c of cols) {
    if (out[c.letter]) continue;
    const n = normalize(c.header.replace(/\*/g, ' ').replace(/#/g, ' number '));
    const own = RULES.find(([re]) => re.test(n));
    let hit = facilityOnly ? facilityKey(n) : own ? own[1] : suggestMapping([{ name: n, type: 'text', options: [] }])[n] ?? '';
    if (hit === SSN_FULL) hit = '';
    const yn = wantsYN(c.header) || /\?/.test(c.header);
    if (hit && yn && sheetSourceByKey(hit)?.kind !== 'yesno') hit = '';
    if (hit) out[c.letter] = hit;
  }
  return out;
}
