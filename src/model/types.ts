export type YesNo = 'Yes' | 'No' | '';
export type EnrollmentStatus = 'Draft' | 'Submitted' | 'In Review' | 'Approved' | 'Denied';
export type EnrollmentAction =
  | 'Initial' | 'Add Location' | 'Update' | 'Reassignment' | 'Recredential' | 'Termination';
export type Confidence = 'parsed' | 'uncertain' | 'missing' | 'confirmed';
export type PayerPreset = 'commercial' | 'tx_medicaid' | 'medicare' | 'none';

export const DOC_TYPES = [
  'Photo ID', 'CAQH Summary', 'State License', 'DEA Certificate', 'State CSR', 'Board Cert',
  'Malpractice COI', 'W-9', 'IRS CP-575/147C', 'EFT / Voided Check', 'CV', 'Gap Explanation',
  'ECFMG / Diploma', 'Signed Attestation', 'OIG/SAM Check', '5%+ Ownership Disclosure',
] as const;
export type DocType = (typeof DOC_TYPES)[number] | string;

/** Issued per group/TIN: tracked on Location.documents, not Provider.documents. */
export const GROUP_DOC_TYPES = [
  'W-9', 'IRS CP-575/147C', 'EFT / Voided Check', '5%+ Ownership Disclosure',
] as const;

export interface DocItem {
  doc_type: DocType;
  file_present: boolean;
  expires_on: string | null; // YYYY-MM-DD
  verified_at: string | null; // YYYY-MM-DD
}

export interface WorkHistoryItem {
  id: string;
  organization: string;
  role: string;
  start_date: string; // YYYY-MM
  end_date: string; // YYYY-MM | 'Present'
  gap_explanation: string;
}

export interface CaqhPracticeLocation {
  name: string;
  address_1: string;
  address_2: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  /** Extra clinic details read from a ProView print. Missing on older imports and on the simple sample layout. */
  details?: CaqhLocationDetails;
}

/** A street address as CAQH lists it (mailing, billing contact, payee). */
export interface CaqhAddress { address_1: string; address_2: string; city: string; state: string; zip: string }

export interface CaqhLocationDetails {
  office_type: string; // e.g. Primary Practice
  county: string;
  email: string;
  fax: string;
  /** "Can general correspondence be sent to this location?" */
  correspondence_here: YesNo;
  mailing: CaqhAddress | null;
  group_npi: string;
  group_medicaid_number: string;
  group_medicare_number: string;
  /** Name on the W-9. */
  w9_name: string;
  group_name: string;
  tax_id: string;
  tax_id_type: string; // Group | Individual
  phone_24_7: YesNo;
  phone_coverage_type: string;
  handicap_accessible: YesNo;
  accepting_new_patients: YesNo;
  /** e.g. "Mon 8:00 AM-5:00 PM; Tue 8:00 AM-5:00 PM" (closed days left out). */
  office_hours: string;
  office_manager: { name: string; phone: string; fax: string; email: string };
  billing: (CaqhAddress & { name: string }) | null;
  payee: (CaqhAddress & { name: string }) | null;
  check_payable_to: string;
}

/** One license as listed in CAQH (all active ones are kept; the primary_license_* fields hold the main one). */
export interface ProviderLicense {
  state: string;
  number: string;
  type: string; // e.g. APN, RN, MD
  status: string;
  issue_date: string; // YYYY-MM-DD
  exp_date: string; // YYYY-MM-DD
}

/** A malpractice policy from CAQH. Provider.malpractice_policies holds the latest, then the one before it. */
export interface MalpracticePolicy {
  carrier: string;
  policy_no: string;
  per_claim: string;
  aggregate: string;
  effective_date: string; // YYYY-MM-DD
  exp_date: string; // YYYY-MM-DD
}

export interface EncryptedValue {
  iv: string; // base64
  ct: string; // base64
}

export interface Provider {
  provider_id: string;
  legal_last_name: string;
  legal_first_name: string;
  middle_name: string;
  suffix: string;
  degree: string;
  gender: string;
  dob: string;
  ssn_encrypted: EncryptedValue | null;
  ssn_last4: string;
  individual_npi: string;
  taxonomy_primary: string;
  taxonomy_secondary: string;
  primary_specialty: string;
  secondary_specialty: string;
  texas_specialty_type: string;
  primary_specialty_cms: string;
  caqh_id: string;
  caqh_status: string;
  caqh_last_attest_date: string;
  primary_license_state: string;
  primary_license_number: string;
  primary_license_effective: string;
  primary_license_exp: string;
  dea_number: string; // may be 'Exempt' | 'N/A'
  dea_exp: string;
  dea_tx_address_match: YesNo;
  board_certified: YesNo;
  board_name: string;
  board_cert_exp: string;
  malpractice_carrier: string;
  malpractice_policy_no: string;
  malpractice_per_claim: string;
  malpractice_aggregate: string;
  malpractice_exp: string;
  hospital_affiliation: string;
  languages: string[];
  telehealth_available: YesNo;
  directory_display: YesNo;
  medical_school: string;
  graduation_year: string;
  residency_completion_year: string;
  oig_sam_cleared: YesNo;
  adverse_action_disclosed: YesNo;
  pecos_enrolled: YesNo;
  ptan_medicare: string;
  medicaid_id: string;
  medicaid_tpi_api: string;
  tmhp_pems_enrollment_type: string;
  reassignment_855r: YesNo;
  eft_588_on_file: YesNo;
  pif2_ownership_disclosed: YesNo;
  age_range_served: string;
  pcp_or_specialist: string;
  work_history: WorkHistoryItem[];
  documents: DocItem[];
  caqh_practice_locations: CaqhPracticeLocation[];
  /** Missing on records saved before this field existed: read with `?? []`. */
  licenses?: ProviderLicense[];
  /** Latest policy first, then the prior one. Missing on older records. */
  malpractice_policies?: MalpracticePolicy[];
  field_confidence: Record<string, Confidence>;
}

export interface Location {
  location_id: string;
  group_name: string;
  dba_name: string;
  group_npi: string;
  ein_tin: string;
  service_location_name: string;
  service_address_1: string;
  service_address_2: string;
  service_city: string;
  service_state: string;
  service_zip: string;
  service_county: string;
  service_phone: string;
  service_fax: string;
  service_email: string;
  billing_address_same: YesNo;
  billing_address_1: string;
  billing_city: string;
  billing_state: string;
  billing_zip: string;
  /** Yes = correspondence goes to the service address (fields are copied on save). Missing on older records. */
  correspondence_address_same?: YesNo;
  correspondence_address_1: string;
  correspondence_city: string;
  correspondence_state: string;
  correspondence_zip: string;
  payto_address_1: string;
  payto_city: string;
  payto_state: string;
  payto_zip: string;
  group_medicaid_number: string;
  group_medicare_number: string;
  office_manager_name: string;
  office_manager_phone: string;
  office_manager_fax: string;
  office_manager_email: string;
  clia_number: string;
  after_hours_access: YesNo;
  handicap_accessible: YesNo;
  cultural_competency: YesNo;
  panel_id_or_ipa_site_code: string;
  documents: DocItem[];
}

export interface Assignment {
  provider_id: string;
  location_id: string;
  is_primary_location: boolean;
  office_hours: string;
  accepting_new_patients: YesNo;
  location_effective_date: string;
  location_status: string;
}

export interface Enrollment {
  provider_id: string;
  location_id: string;
  payer_id: string;
  enrollment_action: EnrollmentAction;
  effective_date_requested: string;
  packet_ready: boolean;
  missing_items_note: string;
  submission_channel: string;
  date_submitted: string;
  tracking_ref_no: string;
  status: EnrollmentStatus;
  effective_date_actual: string;
  owner_analyst: string;
  termination_reason: string;
}

/** A payer's own roster columns (names from the export column catalog), in file order. */
export interface PayerLayout {
  columns: string[];
  /** Columns shown yellow when blank. */
  required: string[];
}

export interface Payer {
  payer_id: string;
  name: string;
  category: string;
  /** Layout template: action codes + starting columns. 'none' = start blank. */
  preset: PayerPreset;
  is_custom: boolean;
  sort_order: number;
  /** Two-letter state this payer serves; '' or missing = any / national. */
  state?: string;
  /** This payer's edited roster layout. Missing = the template's columns. */
  layout?: PayerLayout;
}

export type AuditAction =
  | 'CREATE' | 'UPDATE' | 'DELETE' | 'PDF_IMPORT_OVERWRITE' | 'MERGE' | 'BULK_ROSTER_EXPORT' | 'REVERT'
  /** Phase 6: filled-PDF batch from the Phase 5 form filler (counts and names only). */
  | 'PDF_FORM_GENERATE'
  /** Filled Excel/CSV roster template (counts and names only). */
  | 'SHEET_FORM_GENERATE';

export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface AuditEntry {
  log_id: string;
  timestamp: string; // ISO
  action_type: AuditAction;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  source: string;
  changes: AuditChange[];
  snapshot_before: unknown;
  reverted: boolean;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

/** Phase 5: a reusable blank AcroForm plus its field → source mapping. */
export interface PdfTemplate {
  template_id: string;
  name: string;
  file_name: string;
  pdf_bytes: Uint8Array;
  /** PDF field name → source key (e.g. 'provider.individual_npi'); '' = leave blank. */
  mapping: Record<string, string>;
  created_at: string; // ISO
  updated_at: string; // ISO
}

/** A payer's blank Excel or CSV roster template + how its columns map to app fields (no provider data). */
export interface SheetTemplate {
  template_id: string;
  name: string;
  file_name: string;
  kind: 'xlsx' | 'csv';
  file_bytes: Uint8Array;
  /** Worksheet name (xlsx only; '' for csv). */
  sheet_name: string;
  /** 1-based row holding the column headers. */
  header_row: number;
  /** 1-based row where filled rows start. */
  first_data_row: number;
  /** One row per provider, or one per provider at each picked location. */
  row_mode: 'provider' | 'provider_location';
  /** Column letter (A, B, …, AB) → source key; '' = leave blank. */
  mapping: Record<string, string>;
  created_at: string; // ISO
  updated_at: string; // ISO
}
