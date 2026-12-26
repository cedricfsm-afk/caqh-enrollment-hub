export type YesNo = 'Yes' | 'No' | '';
export type EnrollmentStatus = 'Draft' | 'Submitted' | 'In Review' | 'Info Needed' | 'Contract Sent' | 'Approved' | 'Loaded' | 'Denied';
export type EnrollmentAction =
  | 'Initial' | 'Add Location' | 'Update' | 'Reassignment' | 'Recredential' | 'Termination';
export type Confidence = 'parsed' | 'uncertain' | 'missing' | 'confirmed';
export type PayerPreset = 'commercial' | 'medicaid' | 'tx_medicaid' | 'medicare' | 'none';

export const DOC_TYPES = [
  'Photo ID', 'CAQH Summary', 'State License', 'DEA Certificate', 'State CSR', 'Board Cert',
  'Malpractice COI', 'W-9', 'IRS CP-575/147C', 'EFT / Voided Check', 'CV', 'Gap Explanation',
  'ECFMG / Diploma', 'Signed Attestation', 'OIG/SAM Check', '5%+ Ownership Disclosure',
] as const;
export type DocType = (typeof DOC_TYPES)[number] | string;

/** Issued per group/TIN: tracked on Location.documents, not Provider.documents. A facility checklist adds its own there. */
export const GROUP_DOC_TYPES = [
  'W-9', 'IRS CP-575/147C', 'EFT / Voided Check', '5%+ Ownership Disclosure',
] as const;

export interface DocItem {
  doc_type: DocType;
  file_present: boolean;
  expires_on: string | null; // YYYY-MM-DD
  verified_at: string | null; // YYYY-MM-DD
}

/** A file kept for a provider or facility. Its content is in the `doc_blobs` table and never changes: a new version is a new file. */
export interface StoredFile {
  file_id: string;
  owner_type: 'provider' | 'location';
  owner_id: string;
  doc_type: DocType;
  file_name: string;
  mime: string;
  size: number; // bytes
  added_at: string; // ISO
  /** Set on a payer's welcome letter: the enrollment it is for. The owner is the provider. On a contract or fee schedule the owner is the facility. */
  enrollment?: { location_id: string; payer_id: string };
}
export interface StoredBlob { file_id: string; bytes: Uint8Array }

export interface WorkHistoryItem {
  id: string;
  organization: string;
  role: string;
  start_date: string; // YYYY-MM
  end_date: string; // YYYY-MM | 'Present'
  gap_explanation: string;
  /** Employer address and departure reason from CAQH. Missing on older records and hand-added jobs. */
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  fax?: string;
  reason_left?: string;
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
  /** "Do you practice at this location?" (Yes/No). Missing on older imports. */
  practicing_here?: YesNo;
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
  /** "Do you currently practice in this state?" Missing on older records. */
  practicing?: YesNo;
  /** Yes = a multistate / compact license or privilege, so it may cover other states too. */
  compact?: YesNo;
  /** Added by hand: a CAQH import keeps it. */
  manual?: boolean;
}

/** A DEA registration or a state controlled-substance registration (CDS/CSR): one per state. */
export interface StateRegistration {
  id: string;
  state: string; // two letters
  number: string;
  exp_date: string; // YYYY-MM-DD
}

/** One screening of a provider or group against a downloaded exclusion list. Kept as proof of the check. */
export interface ExclusionCheck {
  id: string;
  checked_on: string; // YYYY-MM-DD
  /** Which list, e.g. "OIG LEIE". */
  list: string;
  file_name: string;
  result: 'Clear' | 'Review';
  matches: ExclusionMatch[];
  /** What the user decided after checking a match on the official site. */
  decision?: 'Not the same person' | 'Excluded';
  decided_on?: string; // YYYY-MM-DD
}
export interface ExclusionMatch {
  name: string;
  npi: string;
  dob: string; // YYYY-MM-DD or ''
  state: string;
  type: string;
  date: string; // YYYY-MM-DD or ''
  /** Who on our side it looks like (the provider, the group, or an owner). */
  who: string;
  why: string;
}

/** One credential checked with whoever issued it (primary source verification). */
export interface Verification {
  id: string;
  /** Which credential: see verifyItems. A new license number is a new item. */
  item: string;
  /** Its name on the day of the check. */
  label: string;
  source: string;
  verified_on: string; // YYYY-MM-DD
  result: 'Verified' | 'Problem found';
  by: string;
  note: string;
  /** The printout, in doc_files. */
  file_id?: string;
}

/** A malpractice policy from CAQH. Provider.malpractice_policies holds the latest, then the one before it. */
export interface MalpracticePolicy {
  carrier: string;
  policy_no: string;
  per_claim: string;
  aggregate: string;
  effective_date: string; // YYYY-MM-DD
  exp_date: string; // YYYY-MM-DD
  /** Carrier address and coverage details. Missing on older records. */
  original_effective_date?: string; // YYYY-MM-DD
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  coverage_type?: string; // Occurrence | Claims Made
  individual?: YesNo;
  self_insured?: YesNo;
}

/** A person with an address, as CAQH lists references and credentialing contacts. */
export interface CaqhContact extends CaqhAddress {
  name: string;
  title: string; // reference: provider type
  phone: string;
  fax: string;
  email: string;
}

export interface CaqhEducation extends CaqhAddress {
  school: string;
  degree: string;
  start: string; // YYYY-MM
  end: string; // YYYY-MM
  graduation_date: string; // YYYY-MM-DD
  completed: YesNo;
  /** Typed or edited here: a CAQH import keeps it. */
  manual?: boolean;
}

export const TRAINING_KINDS = ['Internship', 'Residency', 'Fellowship', 'Teaching Appointment'] as const;
/** One postgraduate program. Always typed in: the CAQH reader does not pick these up. */
export interface PostgradTraining extends CaqhAddress {
  kind: (typeof TRAINING_KINDS)[number] | '';
  specialty: string;
  institution: string;
  start: string; // YYYY-MM
  end: string; // YYYY-MM ('' = still there)
  completed: YesNo;
  director: string;
  /** Only when it is someone else now. */
  current_director: string;
}

/** A professional reference. `manual` = typed or edited here: a CAQH import keeps it. */
export type Reference = CaqhContact & { manual?: boolean; asked_on?: string; received_on?: string; /** YYYY-MM-DD both. */ outcome?: string };
export const REFERENCE_OUTCOMES = ['Good', 'Concerns', 'No answer'] as const;

export interface CaqhHospital extends CaqhAddress {
  name: string;
  start: string; // YYYY-MM
  end: string; // YYYY-MM ('' = current)
  privileges: string; // e.g. Full, Provisional
}

export interface CaqhBoard {
  board: string;
  number: string;
  initial_date: string; // YYYY-MM-DD
  recert_date: string; // YYYY-MM-DD
  exp_date: string; // YYYY-MM-DD
}

/**
 * Extra CAQH details kept for filling long forms (e.g. the Texas Standardized Credentialing Application).
 * Replaced on each CAQH import, except what was typed in here (see keepTyped). Never holds the SSN.
 */
export interface CaqhProfile {
  /** e.g. "Advanced Practice Nurse" (PREPARE section). */
  provider_type: string;
  /** e.g. "US/Canada Graduate". */
  graduate_type: string;
  other_names: YesNo;
  home: CaqhAddress & { county: string; country: string };
  mailing: CaqhAddress | null;
  home_phone: string;
  cell_phone: string;
  correspondence_phone: string;
  correspondence_fax: string;
  email: string;
  birth_city: string;
  birth_state: string;
  birth_country: string;
  us_citizen: YesNo;
  citizenship_country: string;
  work_eligible: YesNo;
  visa_number: string;
  visa_status: string;
  upin: string;
  dea_have: YesNo;
  dea_issue_date: string; // YYYY-MM-DD
  cds_have: YesNo;
  cds: { number: string; state: string; issue_date: string; exp_date: string } | null;
  dps: { number: string; issue_date: string; exp_date: string } | null;
  medicare_participating: YesNo;
  medicare_number: string;
  medicaid_participating: YesNo;
  medicaid_number: string;
  ecfmg_have: YesNo;
  ecfmg_number: string;
  ecfmg_issue_date: string; // YYYY-MM-DD
  /** Professional schools, main degree first. */
  education: CaqhEducation[];
  /** Internships, residencies, fellowships. Missing on older records. */
  training?: PostgradTraining[];
  primary_board: CaqhBoard | null;
  /** "Do you wish to be listed in the directory under this primary specialty?" by plan type. */
  directory: { hmo: YesNo; ppo: YesNo; pos: YesNo };
  hospital_admitting: YesNo;
  hospitals: CaqhHospital[];
  military_served: YesNo;
  military_active: YesNo;
  gaps: Array<{ start: string; end: string; explanation: string }>; // YYYY-MM
  references: Reference[];
  /** Credentialing contacts, with the CAQH practice names each covers ('' = all). */
  credentialing_contacts: Array<CaqhContact & { primary: YesNo; locations: string }>;
  /** Disclosure answers by question number (CAQH TX set = TSCA order). */
  disclosures: Record<string, YesNo>;
  /** Explanations of Yes answers, by question number. Missing on older records. */
  disclosure_notes?: Record<string, string>;
}

/** Of a provider or a facility. */
export type RecordStatus = 'Active' | 'Terminated';
/** Nothing about CAQH is asked of this provider. */
export const withoutCaqh = (p: Pick<Provider, 'no_caqh' | 'caqh_id'>): boolean => !!p.no_caqh && !p.caqh_id.trim();
export const isTerminated = (p: { status?: RecordStatus }): boolean => p.status === 'Terminated';

export interface HospitalPrivilege {
  id: string;
  hospital_name: string;
  hospital_npi: string; // 10 digits
  hospital_ein: string; // digits only
  hospital_address: string;
  // ---- Missing on older records. ----
  status?: PrivilegeStatus | '';
  start_date?: string; // YYYY-MM-DD
  /** When the hospital decides again, usually every 2 or 3 years. */
  reappointment_date?: string; // YYYY-MM-DD
}
export const PRIVILEGE_STATUSES = ['Applied', 'Provisional', 'Active', 'Courtesy', 'Consulting', 'Ended'] as const;
export type PrivilegeStatus = (typeof PRIVILEGE_STATUSES)[number];

/** A malpractice claim against a provider. */
export interface MalpracticeClaim {
  id: string;
  incident_date: string; // YYYY-MM-DD
  filed_date: string; // YYYY-MM-DD
  status: string; // CLAIM_STATUSES
  amount: string;
  carrier: string;
  description: string;
}
export const CLAIM_STATUSES = ['Open', 'Settled', 'Dismissed', 'Judgment'] as const;

/** Something a licensing board did about a provider. */
export interface BoardAction {
  id: string;
  date: string; // YYYY-MM-DD
  state: string;
  action: string;
  status: string; // BOARD_ACTION_STATUSES
  description: string;
}
export const BOARD_ACTION_STATUSES = ['In effect', 'Ended', 'Under appeal'] as const;

export const COURSE_KINDS = ['CME / CE', 'DEA training'] as const;
/** One course. `state` '' = counts for every license. */
export interface Course {
  id: string;
  title: string;
  kind: string; // COURSE_KINDS
  date: string; // YYYY-MM-DD
  hours: string;
  state: string;
}
/** Hours one state wants for a license. */
export interface CourseGoal { state: string; hours: string; /** Courses from this day on count. */ since: string }

/** One NPPES taxonomy row. */
export interface Taxonomy {
  id: string;
  code: string; // e.g. 207Q00000X
  desc: string;
  state: string;
  license: string;
  primary: boolean;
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
  /** State the main DEA registration is for. Missing or '' = not recorded. */
  dea_state?: string;
  /** DEA registrations in other states. Missing on older records. */
  dea_registrations?: StateRegistration[];
  /** State controlled-substance registrations (CDS/CSR). Missing = use the one CAQH listed (see cdsList). */
  cds_registrations?: StateRegistration[];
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
  /** True when the provider has no CAQH profile. Ignored once a CAQH ID is on file: read it with `withoutCaqh`. */
  no_caqh?: boolean;
  /** Extra CAQH details for long forms. Also holds the contact details of hand-made providers. */
  caqh_profile?: CaqhProfile;
  /** Hospital / facility privileges (repeatable). Missing on older records. */
  hospital_privileges?: HospitalPrivilege[];
  /** NPPES taxonomies. The primary one is mirrored into taxonomy_primary. Missing on older records. */
  taxonomies?: Taxonomy[];
  /** Missing = Active. Terminated providers are hidden from rosters unless shown on purpose. */
  status?: RecordStatus;
  termination_date?: string; // YYYY-MM-DD
  /** Default 'N/A'. Missing on older records. */
  ethnicity?: string;
  /** Practice limitations (e.g. age, gender, new patients). Default 'None'. Missing on older records. */
  provider_limitations?: string;
  /** Id of the specialty checklist (src/credentialing/checklists). Set by the user only. */
  provider_type?: string;
  /** Newest first. Missing on older records. */
  exclusion_checks?: ExclusionCheck[];
  verifications?: Verification[];
  /** Changes payers must be told about, newest first. */
  changes?: RecordChange[];
  claims?: MalpracticeClaim[];
  board_actions?: BoardAction[];
  courses?: Course[];
  course_goals?: CourseGoal[];
  /** The one-time 8 hours on substance use that DEA registration asks for. Missing or '' = worked out from the courses. */
  dea_training?: '' | 'Done' | 'Exempt';
  /** For nurse practitioners, physician assistants and others who need one. */
  supervising_name?: string;
  supervising_npi?: string;
  field_confidence: Record<string, Confidence>;
}

export interface Location {
  location_id: string;
  /** Missing = Active. A terminated facility is left out of rosters, Today and Expirations. */
  status?: RecordStatus;
  termination_date?: string; // YYYY-MM-DD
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
  /** Id of the facility checklist (src/credentialing/checklists), for a facility that enrolls as itself. Missing or '' = it does not. */
  facility_type?: string;
  // ---- Facility/Group details. All optional: older records lack them (read with `?? ''` / `?? []`). ----
  /** e.g. Solo, Group, FQHC, Clinic, Hospital-Owned, IPA. */
  group_type?: string;
  /** Federal tax classification, as on the W-9 (line 3). */
  tax_classification?: string;
  /** Languages spoken at the Facility/Group. Default ['English']. */
  languages?: string[];
  /** Defaulted fields (see LOCATION_DEFAULTS) someone has confirmed or edited. Missing = none yet. */
  confirmed_defaults?: string[];
  /** Facility limitations. Default 'None'. */
  practice_limitations?: string;
  authorized_signer_name?: string;
  authorized_signer_title?: string;
  /** Credentialing contact. Forms asking for a Contracting Contact get these too. */
  cred_contact_name?: string;
  cred_contact_title?: string;
  cred_contact_phone?: string;
  cred_contact_fax?: string;
  cred_contact_email?: string;
  /** Days the location is open, Mon–Sun. */
  schedule?: WeekSchedule;
  group_license_number?: string;
  group_license_state?: string;
  group_license_type?: string;
  group_license_effective_date?: string; // YYYY-MM-DD
  group_license_exp_date?: string; // YYYY-MM-DD
  group_malpractice_carrier?: string;
  group_malpractice_policy_no?: string;
  group_malpractice_effective_date?: string; // YYYY-MM-DD
  group_malpractice_exp_date?: string; // YYYY-MM-DD
  group_malpractice_per_claim?: string;
  group_malpractice_aggregate?: string;
  ownership_interests?: OwnershipInterest[];
  /** When this address was last checked in each payer's directory: payer id → YYYY-MM-DD. */
  directory_checks?: Record<string, string>;
  /** The group's own Medicare revalidation due date. */
  medicare_revalidation_due?: string; // YYYY-MM-DD
  /** The group's own Medicaid renewal due date. */
  medicaid_renewal_due?: string; // YYYY-MM-DD
  /** Newest first. Covers the group and its owners. */
  exclusion_checks?: ExclusionCheck[];
  /** Changes payers must be told about, newest first. */
  changes?: RecordChange[];
  /** The group's contract and payment setup with each payer: payer id → setup. Kept on one location of the group: see contracts/setup.ts. */
  payer_setup?: Record<string, PayerSetup>;
}

/** Someone to tell about a change, and by when. */
export interface ChangeNotice {
  /** A payer id, or 'nppes' / 'caqh'. */
  id: string;
  /** Its name on the day this was made. */
  name: string;
  due: string; // YYYY-MM-DD
  told_on: string; // YYYY-MM-DD, '' = not yet
  reference: string;
}
/** A change to a provider or facility that others must be told about. */
export interface RecordChange {
  id: string;
  /** See CHANGE_KINDS (src/credentialing/changes/rules.ts). */
  kind: string;
  what: string;
  happened_on: string; // YYYY-MM-DD
  notices: ChangeNotice[];
}

export const CONTRACT_STATUSES = ['Requested', 'In Review', 'Signed', 'Ended', 'Not Needed'] as const;
export type ContractStatus = '' | (typeof CONTRACT_STATUSES)[number];
export const SETUP_STATUSES = ['Sent', 'Active', 'Not Needed'] as const;
/** '' = not started. */
export type SetupStatus = '' | (typeof SETUP_STATUSES)[number];
/** What a group has in place with one payer, apart from its providers' enrollments. */
export interface PayerSetup {
  contract: ContractStatus;
  effective: string; // YYYY-MM-DD
  /** When it ends, renews, or notice is due. */
  renewal: string; // YYYY-MM-DD
  fee_schedule: string;
  /** Payments by bank transfer. */
  eft: SetupStatus;
  /** Payment details by file. */
  era: SetupStatus;
  /** Claims by file. */
  edi: SetupStatus;
  /** The ID claims are sent to. */
  claims_id: string;
  notes: string;
}

export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];
/** One day of a location schedule. Times are 24-hour HH:MM. */
export interface DayHours { open: boolean; start: string; end: string }
export type WeekSchedule = Record<WeekDay, DayHours>;

/** An owner or controlling interest of a Facility/Group. The SSN is stored encrypted, like a provider's. */
export interface OwnershipInterest {
  id: string;
  full_name: string;
  address: string;
  ownership_pct: string; // e.g. "50"
  interest_type: string; // e.g. Owner, Managing Employee, Officer
  relationship: string;
  ssn_encrypted: EncryptedValue | null;
  ssn_last4: string;
}

export interface Assignment {
  provider_id: string;
  location_id: string;
  is_primary_location: boolean;
  office_hours: string;
  accepting_new_patients: YesNo;
  location_effective_date: string;
  location_status: string;
  /** The day the provider starts seeing patients here. Missing on older records. */
  first_day?: string; // YYYY-MM-DD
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
  // ---- Tracking. All optional: older records lack them. ----
  next_follow_up?: string; // YYYY-MM-DD
  /** When the payer wants recredentialing or revalidation. Blank = estimated from the effective date (see recredDue). */
  recred_due?: string; // YYYY-MM-DD
  /** The day the payer said yes. Set with the status. */
  approved_on?: string; // YYYY-MM-DD
  /** Last day to appeal a denial. */
  appeal_by?: string; // YYYY-MM-DD
  appeal_sent?: string; // YYYY-MM-DD
  /** Application fee, as text. */
  fee?: string;
  fee_paid_on?: string; // YYYY-MM-DD
  /** Names of the payer's plans this enrollment covers, e.g. "Choice POS II". */
  plans?: string[];
  /** Calls and messages, newest first. */
  follow_ups?: FollowUp[];
  /** Earlier rounds with this payer, newest first. */
  history?: EnrollmentRound[];
}

export const CONTACT_METHODS = ['Phone', 'Portal', 'Email', 'Fax', 'Mail', 'Other'] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

/** One contact with the payer about an enrollment. */
export interface FollowUp {
  id: string;
  date: string; // YYYY-MM-DD
  method: ContactMethod;
  /** Who you spoke to. */
  contact: string;
  reference: string;
  note: string;
}

/** A finished request, kept when a new one starts with the same payer. */
export interface EnrollmentRound {
  id: string;
  enrollment_action: EnrollmentAction;
  status: EnrollmentStatus;
  effective_date_requested: string;
  submission_channel: string;
  date_submitted: string;
  tracking_ref_no: string;
  effective_date_actual: string;
  termination_reason: string;
  recred_due: string;
  /** Missing on older rounds. */
  approved_on?: string; // YYYY-MM-DD
  appeal_by?: string;
  appeal_sent?: string;
  fee?: string;
  fee_paid_on?: string;
  closed_on: string; // YYYY-MM-DD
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
  /** Other names this payer goes by, used to match imported rows. */
  aliases?: string[];
  payer_type?: string;
  /** Full http(s) address. Opened only when the user clicks it. */
  portal_url?: string;
  submission_channel?: string;
  notes?: string;
  phone?: string;
  /** Months between recredentialing / revalidation. Missing = the usual cycle (see recredMonths). */
  recred_months?: number;
  /** Days to wait before chasing a submission. Missing = 14. */
  follow_up_days?: number;
  /** Days between checks of the payer's provider directory. 0 = not checked. Missing = see directoryDays. */
  directory_days?: number;
  /** Days this payer gives to report a change. Missing = 30. Medicare has its own rule: see changes/rules.ts. */
  change_days?: number;
  /** Documents this payer asks for, on top of the app's own rules. */
  required_docs?: string[];
  /** This payer's edited roster layout. Missing = the template's columns. */
  layout?: PayerLayout;
}

export type AuditAction =
  | 'CREATE' | 'UPDATE' | 'DELETE' | 'PDF_IMPORT_OVERWRITE' | 'MERGE' | 'BULK_ROSTER_EXPORT' | 'REVERT'
  /** Phase 6: filled-PDF batch from the Phase 5 form filler (counts and names only). */
  | 'PDF_FORM_GENERATE'
  /** One PDF packet for a payer (names of its parts only). */
  | 'PACKET_GENERATE'
  /** A letter saved as a PDF (its kind and who it is about only). */
  | 'LETTER_GENERATE'
  /** Filled Excel/CSV roster template (counts and names only). */
  | 'SHEET_FORM_GENERATE'
  /** One entry for a whole Existing Enrollments import; its rows share the batch_id. */
  | 'BULK_ENROLLMENT_IMPORT'
  /** One entry for a whole Add Payers import. */
  | 'BULK_PAYER_IMPORT'
  | 'BULK_PROVIDER_IMPORT'
  /** One entry for a whole Groups and Facilities import: added and updated locations. */
  | 'BULK_LOCATION_IMPORT'
  /** One entry for a check of everyone against an exclusion list. */
  | 'EXCLUSION_CHECK'
  /** One entry for due dates read from the CMS revalidation list. */
  | 'REVALIDATION_UPDATE';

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
  /** Set on every entry of one bulk import (or of its undo). */
  batch_id?: string;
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
  /** 'facility' = filled with no provider. Missing on templates saved before this choice existed. */
  fill_for?: 'provider' | 'facility';
  /** PDF field name → source key (e.g. 'provider.individual_npi'); '' = leave blank. */
  mapping: Record<string, string>;
  /** Fields the app matched and nobody has checked yet. */
  auto_matched?: string[];
  /** Fields the user set to blank by hand: never matched again. */
  left_blank?: string[];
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
  /** Same as on PdfTemplate. 'facility' = one row per picked location, whatever row_mode says. */
  fill_for?: 'provider' | 'facility';
  /** Column letter (A, B, …, AB) → source key; '' = leave blank. */
  mapping: Record<string, string>;
  /** Same as on PdfTemplate, by column letter. */
  auto_matched?: string[];
  left_blank?: string[];
  created_at: string; // ISO
  updated_at: string; // ISO
}
