import type { Location, Provider } from './types';

export type FieldKind = 'text' | 'date' | 'yesno' | 'list';
export interface FieldDef<T> { field: keyof T & string; label: string; kind?: FieldKind; /** Only one state asks for it. */ state?: string; /** Not for physicians. */ supervised?: boolean }
export interface CardDef<T> { title: string; fields: FieldDef<T>[] }

const yn = <T,>(field: keyof T & string, label: string): FieldDef<T> => ({ field, label, kind: 'yesno' });
const dt = <T,>(field: keyof T & string, label: string): FieldDef<T> => ({ field, label, kind: 'date' });

export const PROVIDER_CARDS: CardDef<Provider>[] = [
  { title: 'Identity', fields: [
    { field: 'legal_last_name', label: 'Last name' }, { field: 'legal_first_name', label: 'First name' },
    { field: 'middle_name', label: 'Middle name' }, { field: 'suffix', label: 'Suffix' },
    { field: 'degree', label: 'Degree' }, { field: 'gender', label: 'Gender' }, dt('dob', 'Date of birth'),
    { field: 'languages', label: 'Languages', kind: 'list' }, { field: 'ethnicity', label: 'Ethnicity' },
  ] },
  { title: 'IDs & CAQH', fields: [
    { field: 'individual_npi', label: 'Individual NPI' }, { field: 'caqh_id', label: 'CAQH ID (now DataSpring)' },
    { field: 'caqh_status', label: 'CAQH status' }, dt('caqh_last_attest_date', 'CAQH last attestation'),
    { field: 'taxonomy_primary', label: 'Primary taxonomy' }, { field: 'taxonomy_secondary', label: 'Secondary taxonomy' },
    { field: 'primary_specialty', label: 'Primary specialty' }, { field: 'secondary_specialty', label: 'Secondary specialty' },
    { field: 'texas_specialty_type', label: 'Texas specialty type', state: 'TX' }, { field: 'primary_specialty_cms', label: 'CMS specialty code' },
    { field: 'pcp_or_specialist', label: 'PCP or specialist' },
  ] },
  { title: 'Main license & DEA', fields: [
    { field: 'primary_license_state', label: 'License state' }, { field: 'primary_license_number', label: 'License number' },
    dt('primary_license_effective', 'License effective'), dt('primary_license_exp', 'License expiration'),
    { field: 'dea_number', label: 'DEA number' }, { field: 'dea_state', label: 'DEA state' }, dt('dea_exp', 'DEA expiration'),
    yn('dea_tx_address_match', 'DEA address matches practice'),
    { field: 'supervising_name', label: 'Supervising physician', supervised: true }, { field: 'supervising_npi', label: 'Supervising physician NPI', supervised: true },
  ] },
  { title: 'Board & education', fields: [
    yn('board_certified', 'Board certified'), { field: 'board_name', label: 'Certifying board' },
    dt('board_cert_exp', 'Board cert expiration'), { field: 'medical_school', label: 'Medical school' },
    { field: 'graduation_year', label: 'Graduation year' }, { field: 'residency_completion_year', label: 'Residency completion year' },
    { field: 'hospital_affiliation', label: 'Primary hospital affiliation' },
  ] },
  { title: 'Malpractice', fields: [
    { field: 'malpractice_carrier', label: 'Carrier' }, { field: 'malpractice_policy_no', label: 'Policy number' },
    { field: 'malpractice_per_claim', label: 'Per claim' }, { field: 'malpractice_aggregate', label: 'Aggregate' },
    dt('malpractice_exp', 'Malpractice expiration'),
  ] },
  { title: 'Medicare, Medicaid & disclosures', fields: [
    yn('pecos_enrolled', 'PECOS enrolled'), { field: 'ptan_medicare', label: 'Medicare PTAN' },
    yn('reassignment_855r', '855R reassignment'), yn('eft_588_on_file', 'EFT 588 on file'),
    { field: 'medicaid_id', label: 'Medicaid ID' }, { field: 'medicaid_tpi_api', label: 'Texas Medicaid TPI/API', state: 'TX' },
    { field: 'tmhp_pems_enrollment_type', label: 'TMHP PEMS enrollment type', state: 'TX' },
    yn('oig_sam_cleared', 'OIG/SAM cleared'), yn('adverse_action_disclosed', 'Adverse action disclosed'),
    { ...yn<Provider>('pif2_ownership_disclosed', 'PIF-2 ownership disclosed'), state: 'TX' },
  ] },
  { title: 'Directory', fields: [
    yn('telehealth_available', 'Telehealth available'), yn('directory_display', 'Display in directory'),
    { field: 'age_range_served', label: 'Age range served' }, { field: 'provider_limitations', label: 'Provider limitations' },
  ] },
];

export const LOCATION_FIELDS: FieldDef<Location>[] = [
  { field: 'group_name', label: 'Group legal name' }, { field: 'dba_name', label: 'DBA name' },
  { field: 'group_npi', label: 'Group NPI' }, { field: 'ein_tin', label: 'Tax ID/EIN' },
  { field: 'service_location_name', label: 'Service location name' },
  { field: 'service_address_1', label: 'Service address 1' }, { field: 'service_address_2', label: 'Service address 2' },
  { field: 'service_city', label: 'Service city' }, { field: 'service_state', label: 'Service state' },
  { field: 'service_zip', label: 'Service ZIP' }, { field: 'service_county', label: 'Service county' },
  { field: 'service_phone', label: 'Service phone' }, { field: 'service_fax', label: 'Service fax' },
  { field: 'service_email', label: 'Service email' },
  yn('billing_address_same', 'Billing same as service'),
  { field: 'billing_address_1', label: 'Billing address' }, { field: 'billing_city', label: 'Billing city' },
  { field: 'billing_state', label: 'Billing state' }, { field: 'billing_zip', label: 'Billing ZIP' },
  yn('correspondence_address_same', 'Correspondence same as service'),
  { field: 'correspondence_address_1', label: 'Correspondence address' }, { field: 'correspondence_city', label: 'Correspondence city' },
  { field: 'correspondence_state', label: 'Correspondence state' }, { field: 'correspondence_zip', label: 'Correspondence ZIP' },
  { field: 'payto_address_1', label: 'Pay-to address' }, { field: 'payto_city', label: 'Pay-to city' },
  { field: 'payto_state', label: 'Pay-to state' }, { field: 'payto_zip', label: 'Pay-to ZIP' },
  { field: 'group_medicaid_number', label: 'Group Medicaid number' }, { field: 'group_medicare_number', label: 'Group Medicare number' },
  { field: 'office_manager_name', label: 'Office manager' }, { field: 'office_manager_phone', label: 'Office manager phone' },
  { field: 'office_manager_fax', label: 'Office manager fax' }, { field: 'office_manager_email', label: 'Office manager email' },
  { field: 'clia_number', label: 'CLIA number' }, yn('after_hours_access', 'After-hours access'),
  yn('handicap_accessible', 'Handicap accessible'), yn('cultural_competency', 'Cultural competency training'),
  { field: 'panel_id_or_ipa_site_code', label: 'Panel ID / IPA site code' },
  { field: 'group_type', label: 'Facility/Group type' }, { field: 'tax_classification', label: 'Tax classification' },
  { field: 'languages', label: 'Facility/Group languages', kind: 'list' }, { field: 'practice_limitations', label: 'Practice/Facility limitations' },
  { field: 'authorized_signer_name', label: 'Authorized signer name' }, { field: 'authorized_signer_title', label: 'Authorized signer title' },
  { field: 'cred_contact_name', label: 'Credentialing contact name' }, { field: 'cred_contact_title', label: 'Credentialing contact title' },
  { field: 'cred_contact_phone', label: 'Credentialing contact phone' }, { field: 'cred_contact_fax', label: 'Credentialing contact fax' },
  { field: 'cred_contact_email', label: 'Credentialing contact email' },
  { field: 'group_license_number', label: 'Facility/Group license number' }, { field: 'group_license_state', label: 'Facility/Group license state' },
  { field: 'group_license_type', label: 'Facility/Group license type' },
  dt('group_license_effective_date', 'Facility/Group license effective'), dt('group_license_exp_date', 'Facility/Group license expiration'),
  { field: 'group_malpractice_carrier', label: 'Group liability carrier' }, { field: 'group_malpractice_policy_no', label: 'Group liability policy number' },
  dt('medicare_revalidation_due', 'Group Medicare revalidation due'), dt('medicaid_renewal_due', 'Group Medicaid renewal due'),
  dt('group_malpractice_effective_date', 'Group liability effective'), dt('group_malpractice_exp_date', 'Group liability expiration'),
  { field: 'group_malpractice_per_claim', label: 'Group liability per claim' }, { field: 'group_malpractice_aggregate', label: 'Group liability aggregate' },
];

export const GROUP_TYPES = ['Solo', 'Group', 'FQHC', 'RHC', 'Clinic', 'Hospital-Owned', 'IPA'];

const LOC_LABELS = new Map<string, string>(LOCATION_FIELDS.map((f) => [f.field, f.label]));
export const locationFieldLabel = (f: string): string => LOC_LABELS.get(f) ?? f;

/** A degree is on file and it is not a physician's. */
const needsSupervisor = (p: Provider): boolean => /[a-z]/i.test(p.degree) && !/\b(M\.?D|D\.?O|MBBS|DPM|DDS|DMD|OD)\b/i.test(p.degree);

/** True when a field belongs on this provider's page: one state's own fields show only with a tie to that state, or when filled. */
export const fieldApplies = (def: FieldDef<Provider>, p: Provider, states: ReadonlySet<string>): boolean =>
  !!String(p[def.field] ?? '').trim() || ((!def.state || states.has(def.state)) && (!def.supervised || needsSupervisor(p)));

const LABELS = new Map<string, string>(PROVIDER_CARDS.flatMap((c) => c.fields.map((f) => [f.field, f.label] as [string, string])));
LABELS.set('ssn', 'SSN');
export const providerFieldLabel = (f: string): string => LABELS.get(f) ?? f;

/** Facility/Group Details sections (field names from LOCATION_FIELDS; any field not listed shows under "Other"). */
export const LOCATION_SECTIONS: Array<{ title: string; fields: Array<keyof Location & string> }> = [
  { title: 'Facility/Group', fields: ['group_name', 'dba_name', 'group_type', 'group_npi', 'ein_tin', 'tax_classification', 'group_medicaid_number', 'group_medicare_number', 'medicare_revalidation_due', 'medicaid_renewal_due', 'clia_number', 'panel_id_or_ipa_site_code'] },
  { title: 'Authorized signer & credentialing contact', fields: ['authorized_signer_name', 'authorized_signer_title', 'cred_contact_name', 'cred_contact_title', 'cred_contact_phone', 'cred_contact_fax', 'cred_contact_email'] },
  { title: 'Facility/Group license', fields: ['group_license_number', 'group_license_state', 'group_license_type', 'group_license_effective_date', 'group_license_exp_date'] },
  { title: 'Group liability insurance', fields: ['group_malpractice_carrier', 'group_malpractice_policy_no', 'group_malpractice_effective_date', 'group_malpractice_exp_date', 'group_malpractice_per_claim', 'group_malpractice_aggregate'] },
  { title: 'Service location', fields: ['service_location_name', 'service_address_1', 'service_address_2', 'service_city', 'service_state', 'service_zip', 'service_county', 'service_phone', 'service_fax', 'service_email'] },
  { title: 'Billing, correspondence & pay-to', fields: ['billing_address_same', 'billing_address_1', 'billing_city', 'billing_state', 'billing_zip', 'correspondence_address_same', 'correspondence_address_1', 'correspondence_city', 'correspondence_state', 'correspondence_zip', 'payto_address_1', 'payto_city', 'payto_state', 'payto_zip'] },
  { title: 'Office manager', fields: ['office_manager_name', 'office_manager_phone', 'office_manager_fax', 'office_manager_email'] },
  { title: 'Access & services', fields: ['after_hours_access', 'handicap_accessible', 'cultural_competency', 'languages', 'practice_limitations'] },
];
