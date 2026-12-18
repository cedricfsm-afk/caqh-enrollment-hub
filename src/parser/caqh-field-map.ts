import type { Provider } from '../model/types';

export type SectionKey = 'personal' | 'ids' | 'locations' | 'education' | 'malpractice' | 'disclosures';

/** Section header text as it appears in CAQH ProView summaries. Adjust against real samples. */
export const CAQH_SECTIONS: Record<SectionKey, string[]> = {
  personal: ['Personal Information'],
  ids: ['Professional IDs', 'Professional Identifiers'],
  locations: ['Practice Locations', 'Practice Location Information'],
  education: ['Education & Training', 'Education and Training'],
  malpractice: ['Malpractice Insurance', 'Professional Liability Insurance'],
  disclosures: ['Disclosures', 'Disclosure Questions'],
};

const mdyToIso = (s: string) => {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : s;
};
const money = (s: string) => s.replace(/[$,\s]/g, '');
const yesNo = (s: string) => (/^y/i.test(s) ? 'Yes' : /^n/i.test(s) ? 'No' : s);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface FieldRule {
  section: SectionKey;
  labels: string[];
  field: keyof Provider | 'ssn';
  pattern?: RegExp; // checked after normalize; mismatch → uncertain
  normalize?: (s: string) => string;
  optional?: boolean; // blank is fine (not "missing")
}

const date = (section: SectionKey, field: keyof Provider, ...labels: string[]): FieldRule =>
  ({ section, field, labels, normalize: mdyToIso, pattern: DATE });

/** The only place CAQH labels live. */
export const CAQH_FIELD_MAP: FieldRule[] = [
  { section: 'personal', field: 'legal_last_name', labels: ['Last Name'] },
  { section: 'personal', field: 'legal_first_name', labels: ['First Name'] },
  { section: 'personal', field: 'middle_name', labels: ['Middle Name'], optional: true },
  { section: 'personal', field: 'suffix', labels: ['Suffix'], optional: true },
  { section: 'personal', field: 'degree', labels: ['Degree', 'Professional Degree'] },
  { section: 'personal', field: 'gender', labels: ['Gender'] },
  date('personal', 'dob', 'Date of Birth', 'DOB'),
  { section: 'personal', field: 'ssn', labels: ['Social Security Number', 'SSN'], normalize: (s) => s.replace(/[\s-]/g, ''), pattern: /^\d{9}$/ },
  { section: 'ids', field: 'individual_npi', labels: ['NPI Number (Type 1)', 'Individual NPI', 'NPI'], pattern: /^\d{10}$/ },
  { section: 'ids', field: 'caqh_id', labels: ['CAQH Provider ID', 'CAQH ID'], pattern: /^\d{5,10}$/ },
  date('ids', 'caqh_last_attest_date', 'Last Attestation Date', 'Attestation Date'),
  { section: 'ids', field: 'taxonomy_primary', labels: ['Primary Taxonomy', 'Taxonomy Code'], pattern: /^[0-9A-Z]{9}X$/ },
  { section: 'ids', field: 'primary_specialty', labels: ['Primary Specialty'] },
  { section: 'ids', field: 'primary_license_state', labels: ['License State'], pattern: /^[A-Z]{2}$/ },
  { section: 'ids', field: 'primary_license_number', labels: ['License Number'] },
  date('ids', 'primary_license_effective', 'License Issue Date', 'License Effective Date'),
  date('ids', 'primary_license_exp', 'License Expiration Date'),
  { section: 'ids', field: 'dea_number', labels: ['DEA Number'], pattern: /^([A-Z]{2}\d{7}|Exempt|N\/A)$/ },
  date('ids', 'dea_exp', 'DEA Expiration Date'),
  { section: 'education', field: 'medical_school', labels: ['Medical School', 'Professional School'] },
  { section: 'education', field: 'graduation_year', labels: ['Graduation Year'], pattern: /^\d{4}$/ },
  { section: 'education', field: 'residency_completion_year', labels: ['Residency Completion Year'], pattern: /^\d{4}$/, optional: true },
  { section: 'education', field: 'board_certified', labels: ['Board Certified'], normalize: yesNo, pattern: /^(Yes|No)$/ },
  { section: 'education', field: 'board_name', labels: ['Certifying Board'], optional: true },
  { ...date('education', 'board_cert_exp', 'Board Certification Expiration'), optional: true },
  { section: 'malpractice', field: 'malpractice_carrier', labels: ['Carrier', 'Insurance Carrier'] },
  { section: 'malpractice', field: 'malpractice_policy_no', labels: ['Policy Number'] },
  { section: 'malpractice', field: 'malpractice_per_claim', labels: ['Per Claim Amount', 'Per Occurrence Amount'], normalize: money, pattern: /^\d+$/ },
  { section: 'malpractice', field: 'malpractice_aggregate', labels: ['Aggregate Amount'], normalize: money, pattern: /^\d+$/ },
  date('malpractice', 'malpractice_exp', 'Expiration Date'),
  { section: 'disclosures', field: 'adverse_action_disclosed', labels: ['Adverse Action Disclosed'], normalize: yesNo, pattern: /^(Yes|No)$/ },
];

export const LOCATION_LABELS = {
  name: ['Practice Name'],
  address: ['Address'],
  cityStateZip: ['City/State/ZIP'],
  phone: ['Phone'],
};
