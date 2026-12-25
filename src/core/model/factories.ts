import { WEEK_DAYS, type Assignment, type CaqhProfile, type Enrollment, type EnrollmentAction, type EnrollmentStatus, type Location, type Provider, type WeekSchedule } from './types';

/** Every day closed, no times: a new location has no hours until someone enters them. */
export const blankSchedule = (): WeekSchedule => Object.fromEntries(WEEK_DAYS.map((d) => [d, { open: false, start: '', end: '' }])) as WeekSchedule;

export const blankProvider = (provider_id: string): Provider => ({
  provider_id, legal_last_name: '', legal_first_name: '', middle_name: '', suffix: '', degree: '',
  gender: '', dob: '', ssn_encrypted: null, ssn_last4: '', individual_npi: '', taxonomy_primary: '',
  taxonomy_secondary: '', primary_specialty: '', secondary_specialty: '', texas_specialty_type: '',
  primary_specialty_cms: '', caqh_id: '', caqh_status: '', caqh_last_attest_date: '',
  primary_license_state: '', primary_license_number: '', primary_license_effective: '',
  primary_license_exp: '', dea_number: '', dea_exp: '', dea_tx_address_match: '', board_certified: '',
  board_name: '', board_cert_exp: '', malpractice_carrier: '', malpractice_policy_no: '',
  malpractice_per_claim: '', malpractice_aggregate: '', malpractice_exp: '', hospital_affiliation: '',
  telehealth_available: '', directory_display: '', medical_school: '', graduation_year: '',
  residency_completion_year: '', oig_sam_cleared: '', adverse_action_disclosed: '', pecos_enrolled: '',
  ptan_medicare: '', medicaid_id: '', medicaid_tpi_api: '', tmhp_pems_enrollment_type: '',
  reassignment_855r: '', eft_588_on_file: '', pif2_ownership_disclosed: '', age_range_served: '',
  pcp_or_specialist: '', work_history: [], documents: [], caqh_practice_locations: [], licenses: [], malpractice_policies: [], field_confidence: {},
  ...PROVIDER_DEFAULTS, languages: [...PROVIDER_DEFAULTS.languages],
});

/** Holds the contact details typed for a provider who was not imported from CAQH. */
export const blankCaqhProfile = (): CaqhProfile => ({
  provider_type: '', graduate_type: '', other_names: '', home: { address_1: '', address_2: '', city: '', state: '', zip: '', county: '', country: '' },
  mailing: null, home_phone: '', cell_phone: '', correspondence_phone: '', correspondence_fax: '', email: '', birth_city: '', birth_state: '',
  birth_country: '', us_citizen: '', citizenship_country: '', work_eligible: '', visa_number: '', visa_status: '', upin: '', dea_have: '',
  dea_issue_date: '', cds_have: '', cds: null, dps: null, medicare_participating: '', medicare_number: '', medicaid_participating: '',
  medicaid_number: '', ecfmg_have: '', ecfmg_number: '', ecfmg_issue_date: '', education: [], primary_board: null,
  directory: { hmo: '', ppo: '', pos: '' }, hospital_admitting: '', hospitals: [], military_served: '', military_active: '', gaps: [],
  references: [], credentialing_contacts: [], disclosures: {},
});

/** Defaults for new records. Forms and exports also fall back to these when a field is blank (see FILL_DEFAULTS). */
export const PROVIDER_DEFAULTS = { languages: ['English'], ethnicity: 'N/A', provider_limitations: 'None' } satisfies Partial<Provider>;
export const LOCATION_DEFAULTS = { languages: ['English'], handicap_accessible: 'Yes', practice_limitations: 'None' } satisfies Partial<Location>;

/** Source key → text used when the record's value is blank. */
export const FILL_DEFAULTS: Record<string, string> = {
  'provider.languages': 'English', 'provider.ethnicity': 'N/A', 'provider.provider_limitations': 'None',
  'location.languages': 'English', 'location.handicap_accessible': 'Yes', 'location.practice_limitations': 'None',
};

export const blankLocation = (location_id: string): Location => ({
  location_id, group_name: '', dba_name: '', group_npi: '', ein_tin: '', service_location_name: '',
  service_address_1: '', service_address_2: '', service_city: '', service_state: '', service_zip: '',
  service_county: '', service_phone: '', service_fax: '', service_email: '', billing_address_same: 'Yes', billing_address_1: '',
  billing_city: '', billing_state: '', billing_zip: '', correspondence_address_same: 'No', correspondence_address_1: '', correspondence_city: '',
  correspondence_state: '', correspondence_zip: '', payto_address_1: '', payto_city: '', payto_state: '',
  payto_zip: '', group_medicaid_number: '', group_medicare_number: '',
  office_manager_name: '', office_manager_phone: '', office_manager_fax: '', office_manager_email: '', clia_number: '', after_hours_access: '', cultural_competency: '',
  panel_id_or_ipa_site_code: '', documents: [],
  ...LOCATION_DEFAULTS, languages: [...LOCATION_DEFAULTS.languages],
  group_type: '', authorized_signer_name: '', authorized_signer_title: '',
  cred_contact_name: '', cred_contact_title: '', cred_contact_phone: '', cred_contact_fax: '', cred_contact_email: '',
  schedule: blankSchedule(),
  group_license_number: '', group_license_state: '', group_license_type: '', group_license_effective_date: '', group_license_exp_date: '',
  group_malpractice_carrier: '', group_malpractice_policy_no: '', group_malpractice_effective_date: '', group_malpractice_exp_date: '',
  group_malpractice_per_claim: '', group_malpractice_aggregate: '',
  ownership_interests: [],
});

export const blankAssignment = (provider_id: string, location_id: string): Assignment => ({
  provider_id, location_id, is_primary_location: false, office_hours: '', accepting_new_patients: '',
  location_effective_date: '', location_status: 'Active',
});

export const blankEnrollment = (provider_id: string, location_id: string, payer_id: string): Enrollment => ({
  provider_id, location_id, payer_id, enrollment_action: 'Initial', effective_date_requested: '',
  packet_ready: false, missing_items_note: '', submission_channel: '', date_submitted: '',
  tracking_ref_no: '', status: 'Draft', effective_date_actual: '', owner_analyst: '', termination_reason: '',
});

export const ENROLLMENT_STATUSES: EnrollmentStatus[] = ['Draft', 'Submitted', 'In Review', 'Info Needed', 'Contract Sent', 'Approved', 'Loaded', 'Denied'];
export const ENROLLMENT_ACTIONS: EnrollmentAction[] = ['Initial', 'Add Location', 'Update', 'Reassignment', 'Recredential', 'Termination'];
