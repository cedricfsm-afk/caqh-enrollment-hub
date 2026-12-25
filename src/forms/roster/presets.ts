import { digitsOnly, maskSsn } from '../../core/model/ssn';
import type {
  Assignment, Enrollment, EnrollmentAction, Location, Payer, PayerPreset, Provider,
} from '../../core/model/types';
import { forState, licenseFor } from '../../core/model/credentials';
import { coverageLimits, exportDate as d, yn } from '../../files/format';
import { formatSchedule } from '../../core/model/schedule';
import { officeHours } from '../pdf/caqh-sources';

/** One joined Provider × Location × Payer row, before formatting. */
export interface RowCtx {
  provider: Provider;
  location: Location;
  assignment: Assignment;
  enrollment: Enrollment;
  payer: Payer;
  /** Provider assigned to the location with no enrollment for the chosen payers: action/payer cells blank. */
  noEnrollment?: boolean;
}

export type ExportPreset = Exclude<PayerPreset, 'none'>;

type Getter = (r: RowCtx, preset: PresetDef) => string;

export interface PresetDef {
  id: ExportPreset;
  label: string;
  fileStem: string;
  /** Column order exactly as in the build plan. */
  columns: string[];
  /** Columns highlighted yellow when blank. Proposed list, to be reviewed. */
  required: string[];
  /** Columns required only for some rows, e.g. Termination_Reason on a termination. */
  requiredWhen?: Record<string, (r: RowCtx) => boolean>;
  /** enrollment_action → the code this payer family's roster expects. Tune here. */
  actionCodes: Record<EnrollmentAction, string>;
}

/** The provider with the license and DEA of the row's own state. */
const here = (r: RowCtx) => forState(r.provider, r.location.service_state);
/** TX_ columns only ever hold a Texas license. */
const tx = (r: RowCtx) => licenseFor(r.provider, 'TX');
const dea = (p: Provider) => p.dea_number;
const deaExempt = (p: Provider) => /^(exempt|n\/a)$/i.test(p.dea_number.trim());
const degreeSuffix = (p: Provider) => [p.suffix, p.degree].map((s) => s.trim()).filter(Boolean).join(', ');
const billing = (l: Location) =>
  l.billing_address_same === 'Yes'
    ? { a1: l.service_address_1, city: l.service_city, state: l.service_state, zip: l.service_zip }
    : { a1: l.billing_address_1, city: l.billing_city, state: l.billing_state, zip: l.billing_zip };
const pecosStatus = (p: Provider) => (p.pecos_enrolled === 'Yes' ? 'Enrolled' : p.pecos_enrolled === 'No' ? 'Not Enrolled' : '');
const effective = (r: RowCtx) =>
  r.enrollment.effective_date_requested || r.enrollment.effective_date_actual || r.assignment.location_effective_date;

/** Every column name used by any preset, mapped to how it is filled. */
export const GETTERS: Record<string, Getter> = {
  // Action and dates
  Update_Type: (r, p) => r.noEnrollment ? '' : p.actionCodes[r.enrollment.enrollment_action] ?? r.enrollment.enrollment_action,
  Action_Type: (r, p) => r.noEnrollment ? '' : p.actionCodes[r.enrollment.enrollment_action] ?? r.enrollment.enrollment_action,
  Enrollment_Action: (r, p) => r.noEnrollment ? '' : p.actionCodes[r.enrollment.enrollment_action] ?? r.enrollment.enrollment_action,
  Effective_Date: (r) => d(effective(r)),
  Termination_Reason: (r) => r.enrollment.termination_reason,
  // Payer
  Payer_MCO_Name: (r) => r.payer.name,
  Payer_Program: (r) => r.payer.name,
  TMHP_PEMS_Enrollment_Type: (r) => r.provider.tmhp_pems_enrollment_type,
  Medicaid_ID: (r) => r.provider.medicaid_id,
  Medicaid_TPI_or_API: (r) => r.provider.medicaid_tpi_api || r.provider.medicaid_id,
  PECOS_Enrollment_Status: (r) => pecosStatus(r.provider),
  Medicare_PTAN: (r) => r.provider.ptan_medicare,
  // Group
  Group_Legal_Name: (r) => r.location.group_name,
  DBA_Name: (r) => r.location.dba_name,
  Group_TIN_EIN: (r) => digitsOnly(r.location.ein_tin),
  Group_NPI_Type2: (r) => r.location.group_npi,
  // Provider identity
  Individual_NPI_Type1: (r) => r.provider.individual_npi,
  CAQH_Provider_ID: (r) => r.provider.caqh_id,
  CAQH_Last_Attest_Date: (r) => d(r.provider.caqh_last_attest_date),
  Provider_Last_Name: (r) => r.provider.legal_last_name,
  Provider_First_Name: (r) => r.provider.legal_first_name,
  Provider_Middle_Name: (r) => r.provider.middle_name,
  Degree_Suffix: (r) => degreeSuffix(r.provider),
  DOB: (r) => d(r.provider.dob),
  Gender: (r) => r.provider.gender,
  // Never the full SSN: only the stored last four, masked.
  SSN_Last4_Masked: (r) => maskSsn(r.provider.ssn_last4),
  // Specialty
  Primary_Taxonomy_Code: (r) => r.provider.taxonomy_primary,
  Secondary_Taxonomy_Code: (r) => r.provider.taxonomy_secondary,
  Primary_Specialty: (r) => r.provider.primary_specialty,
  Texas_Specialty_Type: (r) => r.provider.texas_specialty_type,
  Primary_Specialty_CMS: (r) => r.provider.primary_specialty_cms,
  Board_Certified_YN: (r) => yn(r.provider.board_certified),
  Board_Cert_Expiration: (r) => d(r.provider.board_cert_exp),
  Medical_School_Name: (r) => r.provider.medical_school,
  Graduation_Year: (r) => r.provider.graduation_year,
  Residency_Completion_Year: (r) => r.provider.residency_completion_year,
  // License, DEA, malpractice
  State_License_State: (r) => here(r).primary_license_state,
  State_License_Number: (r) => here(r).primary_license_number,
  TX_License_Number: (r) => tx(r)?.number ?? '',
  State_License_Effective_Date: (r) => d(here(r).primary_license_effective),
  TX_License_Effective_Date: (r) => d(tx(r)?.issue_date ?? ''),
  State_License_Exp: (r) => d(here(r).primary_license_exp),
  State_License_Expiration_Date: (r) => d(here(r).primary_license_exp),
  TX_License_Expiration_Date: (r) => d(tx(r)?.exp_date ?? ''),
  DEA_Number: (r) => dea(here(r)),
  DEA_Expiration: (r) => (deaExempt(r.provider) ? '' : d(here(r).dea_exp)),
  DEA_Expiration_Date: (r) => (deaExempt(r.provider) ? '' : d(here(r).dea_exp)),
  DEA_TX_Address_Match_YN: (r) => (deaExempt(r.provider) ? '' : yn(r.provider.dea_tx_address_match)),
  Malpractice_Carrier: (r) => r.provider.malpractice_carrier,
  Malpractice_Policy_No: (r) => r.provider.malpractice_policy_no,
  Malpractice_Coverage_Limits: (r) => coverageLimits(r.provider.malpractice_per_claim, r.provider.malpractice_aggregate),
  Malpractice_Exp: (r) => d(r.provider.malpractice_exp),
  Primary_Hospital_Affiliation: (r) => r.provider.hospital_affiliation,
  // Compliance flags
  CLIA_Number_If_Applicable: (r) => r.location.clia_number,
  OIG_SAM_Exclusion_Check_YN: (r) => yn(r.provider.oig_sam_cleared),
  OIG_SAM_Cleared_YN: (r) => yn(r.provider.oig_sam_cleared),
  PIF2_Ownership_Disclosed_YN: (r) => yn(r.provider.pif2_ownership_disclosed),
  Adverse_Action_Disclosed_YN: (r) => yn(r.provider.adverse_action_disclosed),
  Reassignment_855R_YN: (r) => yn(r.provider.reassignment_855r),
  EFT_588_On_File_YN: (r) => yn(r.provider.eft_588_on_file),
  // Service location
  Service_Location_Name: (r) => r.location.service_location_name,
  Service_Address_1: (r) => r.location.service_address_1,
  Service_Address_2: (r) => r.location.service_address_2,
  Service_City: (r) => r.location.service_city,
  Service_State: (r) => r.location.service_state,
  Service_Zip: (r) => r.location.service_zip,
  Service_County: (r) => r.location.service_county,
  Service_Phone: (r) => r.location.service_phone,
  Service_Fax: (r) => r.location.service_fax,
  // Billing, correspondence, pay-to
  Billing_Address_Same_YN: (r) => yn(r.location.billing_address_same),
  Billing_Address_1: (r) => billing(r.location).a1,
  Billing_City: (r) => billing(r.location).city,
  Billing_State: (r) => billing(r.location).state,
  Billing_Zip: (r) => billing(r.location).zip,
  Correspondence_Address_1: (r) => r.location.correspondence_address_1,
  Correspondence_City: (r) => r.location.correspondence_city,
  Correspondence_State: (r) => r.location.correspondence_state,
  Correspondence_Zip: (r) => r.location.correspondence_zip,
  PayTo_Address_1: (r) => r.location.payto_address_1,
  PayTo_City: (r) => r.location.payto_city,
  PayTo_State: (r) => r.location.payto_state,
  PayTo_Zip: (r) => r.location.payto_zip,
  // Practice details
  Accepting_New_Patients_YN: (r) => yn(r.assignment.accepting_new_patients),
  Accepting_New_Medicare_Patients_YN: (r) => yn(r.assignment.accepting_new_patients),
  Office_Hours: (r) => officeHours({ assignment: r.assignment, location: r.location, caqhLocation: null }),
  Languages_Spoken: (r) => r.provider.languages.filter(Boolean).join(', ') || 'English',
  Telehealth_Available_YN: (r) => yn(r.provider.telehealth_available),
  Directory_Display_YN: (r) => yn(r.provider.directory_display),
  Age_Range_Served: (r) => r.provider.age_range_served,
  After_Hours_Access_YN: (r) => yn(r.location.after_hours_access),
  Handicap_Accessible_YN: (r) => yn(r.location.handicap_accessible || 'Yes'),
  Cultural_Competency_YN: (r) => yn(r.location.cultural_competency),
  PCP_or_Specialist: (r) => r.provider.pcp_or_specialist,
  Panel_ID_Or_IPA_Site_Code: (r) => r.location.panel_id_or_ipa_site_code,
  // Provider status, privileges, taxonomies
  Provider_Status: (r) => r.provider.status ?? 'Active',
  Provider_Termination_Date: (r) => d(r.provider.termination_date ?? ''),
  Provider_Ethnicity: (r) => r.provider.ethnicity || 'N/A',
  Hospital_Privileges_Name: (r) => r.provider.hospital_privileges?.[0]?.hospital_name ?? '',
  Hospital_Privileges_NPI: (r) => r.provider.hospital_privileges?.[0]?.hospital_npi ?? '',
  Hospital_Privileges_EIN: (r) => digitsOnly(r.provider.hospital_privileges?.[0]?.hospital_ein),
  Hospital_Privileges_Address: (r) => r.provider.hospital_privileges?.[0]?.hospital_address ?? '',
  // Facility/Group details
  Facility_Group_Type: (r) => r.location.group_type ?? '',
  Authorized_Signer_Name: (r) => r.location.authorized_signer_name ?? '',
  Authorized_Signer_Title: (r) => r.location.authorized_signer_title ?? '',
  Credentialing_Contact_Name: (r) => r.location.cred_contact_name ?? '',
  Credentialing_Contact_Title: (r) => r.location.cred_contact_title ?? '',
  Credentialing_Contact_Phone: (r) => r.location.cred_contact_phone ?? '',
  Credentialing_Contact_Fax: (r) => r.location.cred_contact_fax ?? '',
  Credentialing_Contact_Email: (r) => r.location.cred_contact_email ?? '',
  // Contracting contact = the credentialing contact.
  Contracting_Contact_Name: (r) => r.location.cred_contact_name ?? '',
  Contracting_Contact_Title: (r) => r.location.cred_contact_title ?? '',
  Contracting_Contact_Phone: (r) => r.location.cred_contact_phone ?? '',
  Contracting_Contact_Fax: (r) => r.location.cred_contact_fax ?? '',
  Contracting_Contact_Email: (r) => r.location.cred_contact_email ?? '',
  Location_Schedule: (r) => formatSchedule(r.location.schedule),
  Group_License_Number: (r) => r.location.group_license_number ?? '',
  Group_License_State: (r) => r.location.group_license_state ?? '',
  Group_License_Type: (r) => r.location.group_license_type ?? '',
  Group_License_Effective_Date: (r) => d(r.location.group_license_effective_date ?? ''),
  Group_License_Exp_Date: (r) => d(r.location.group_license_exp_date ?? ''),
  Group_Liability_Carrier: (r) => r.location.group_malpractice_carrier ?? '',
  Group_Liability_Policy_No: (r) => r.location.group_malpractice_policy_no ?? '',
  Group_Liability_Effective_Date: (r) => d(r.location.group_malpractice_effective_date ?? ''),
  Group_Liability_Exp_Date: (r) => d(r.location.group_malpractice_exp_date ?? ''),
  Group_Liability_Coverage_Limits: (r) => coverageLimits(r.location.group_malpractice_per_claim ?? '', r.location.group_malpractice_aggregate ?? ''),
};

const cols = (s: string) => s.split(',');
const isTerm = (r: RowCtx) => r.enrollment.enrollment_action === 'Termination';

/** Columns every preset treats as required (when the preset has them). */
const CORE_REQUIRED = [
  'Effective_Date', 'Group_Legal_Name', 'Group_TIN_EIN', 'Group_NPI_Type2', 'Individual_NPI_Type1',
  'Provider_Last_Name', 'Provider_First_Name', 'Degree_Suffix', 'DOB', 'Primary_Taxonomy_Code',
  'Malpractice_Carrier', 'Malpractice_Policy_No', 'Malpractice_Exp',
  'Service_Location_Name', 'Service_Address_1', 'Service_City', 'Service_State', 'Service_Zip', 'Service_Phone',
];

export const PRESETS: Record<ExportPreset, PresetDef> = {
  commercial: {
    id: 'commercial',
    label: 'Commercial (Aetna, BCBS, Cigna, UHC, Multiplan)',
    fileStem: 'commercial',
    columns: cols('Update_Type,Effective_Date,Termination_Reason,Group_Legal_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,CAQH_Provider_ID,CAQH_Last_Attest_Date,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,Gender,Primary_Taxonomy_Code,Primary_Specialty,Secondary_Taxonomy_Code,Board_Certified_YN,Board_Cert_Expiration,State_License_State,State_License_Number,State_License_Exp,DEA_Number,DEA_Expiration,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Coverage_Limits,Malpractice_Exp,Primary_Hospital_Affiliation,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_Phone,Service_Fax,Billing_Address_Same_YN,Billing_Address_1,Billing_City,Billing_State,Billing_Zip,Accepting_New_Patients_YN,Office_Hours,Languages_Spoken,Telehealth_Available_YN,Directory_Display_YN'),
    required: [
      ...CORE_REQUIRED, 'Update_Type', 'CAQH_Provider_ID', 'Gender', 'Primary_Specialty', 'State_License_State',
      'State_License_Number', 'State_License_Exp', 'Malpractice_Coverage_Limits', 'Billing_Address_1', 'Billing_City',
      'Billing_State', 'Billing_Zip', 'Accepting_New_Patients_YN',
    ],
    requiredWhen: { Termination_Reason: isTerm },
    actionCodes: {
      Initial: 'Add', 'Add Location': 'Add Location', Update: 'Change', Reassignment: 'Change',
      Recredential: 'Recredential', Termination: 'Term',
    },
  },
  medicaid: {
    id: 'medicaid',
    label: 'State Medicaid & Medicaid plans (any state)',
    fileStem: 'medicaid',
    columns: cols('Action_Type,Effective_Date,Payer_MCO_Name,Medicaid_ID,Group_Legal_Name,DBA_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,SSN_Last4_Masked,Primary_Taxonomy_Code,Primary_Specialty,Secondary_Taxonomy_Code,State_License_State,State_License_Number,State_License_Effective_Date,State_License_Expiration_Date,DEA_Number,DEA_Expiration_Date,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Exp,CLIA_Number_If_Applicable,OIG_SAM_Exclusion_Check_YN,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_County,Service_Phone,Service_Fax,Correspondence_Address_1,Correspondence_City,Correspondence_State,Correspondence_Zip,PayTo_Address_1,PayTo_City,PayTo_State,PayTo_Zip,Accepting_New_Patients_YN,Age_Range_Served,Office_Hours,After_Hours_Access_YN,Handicap_Accessible_YN,Languages_Spoken,Cultural_Competency_YN'),
    required: [
      ...CORE_REQUIRED, 'Action_Type', 'Payer_MCO_Name', 'SSN_Last4_Masked', 'Primary_Specialty',
      'State_License_State', 'State_License_Number', 'State_License_Expiration_Date', 'OIG_SAM_Exclusion_Check_YN', 'Service_County',
      'PayTo_Address_1', 'PayTo_City', 'PayTo_State', 'PayTo_Zip', 'Accepting_New_Patients_YN',
    ],
    requiredWhen: {
      // The state gives the ID at first enrollment; rosters need it afterwards.
      Medicaid_ID: (r) => r.enrollment.enrollment_action !== 'Initial',
    },
    actionCodes: {
      Initial: 'New Enrollment', 'Add Location': 'Add Location', Update: 'Maintenance', Reassignment: 'Maintenance',
      Recredential: 'Revalidation', Termination: 'Termination',
    },
  },
  tx_medicaid: {
    id: 'tx_medicaid',
    label: 'Texas Medicaid & MCO (TMHP, Superior, Molina, Amerigroup/Wellpoint)',
    fileStem: 'tx-medicaid',
    columns: cols('Action_Type,Effective_Date,Payer_MCO_Name,TMHP_PEMS_Enrollment_Type,Medicaid_TPI_or_API,Group_Legal_Name,DBA_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,SSN_Last4_Masked,Primary_Taxonomy_Code,Texas_Specialty_Type,Secondary_Taxonomy_Code,TX_License_Number,TX_License_Effective_Date,TX_License_Expiration_Date,DEA_Number,DEA_TX_Address_Match_YN,DEA_Expiration_Date,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Exp,CLIA_Number_If_Applicable,OIG_SAM_Exclusion_Check_YN,PIF2_Ownership_Disclosed_YN,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_County,Service_Phone,Service_Fax,Correspondence_Address_1,Correspondence_City,Correspondence_State,Correspondence_Zip,PayTo_Address_1,PayTo_City,PayTo_State,PayTo_Zip,Accepting_New_Patients_YN,Age_Range_Served,Office_Hours,After_Hours_Access_YN,Handicap_Accessible_YN,Languages_Spoken,Cultural_Competency_YN'),
    required: [
      ...CORE_REQUIRED, 'Action_Type', 'Payer_MCO_Name', 'SSN_Last4_Masked', 'Texas_Specialty_Type',
      'TX_License_Number', 'TX_License_Expiration_Date', 'OIG_SAM_Exclusion_Check_YN', 'Service_County',
      'PayTo_Address_1', 'PayTo_City', 'PayTo_State', 'PayTo_Zip', 'Accepting_New_Patients_YN',
    ],
    requiredWhen: {
      // A TPI exists only after first enrollment; MCO rosters need it afterwards.
      Medicaid_TPI_or_API: (r) => r.enrollment.enrollment_action !== 'Initial',
    },
    actionCodes: {
      Initial: 'New Enrollment', 'Add Location': 'Add Location', Update: 'Maintenance', Reassignment: 'Maintenance',
      Recredential: 'Revalidation', Termination: 'Termination',
    },
  },
  medicare: {
    id: 'medicare',
    label: 'Medicare & WellMed (Medicare FFS/PECOS, MA, WellMed)',
    fileStem: 'medicare',
    columns: cols('Enrollment_Action,Effective_Date,Payer_Program,PECOS_Enrollment_Status,Medicare_PTAN,Group_Legal_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,SSN_Last4_Masked,Primary_Specialty_CMS,Primary_Taxonomy_Code,Medical_School_Name,Graduation_Year,Residency_Completion_Year,Board_Certified_YN,State_License_State,State_License_Number,State_License_Effective_Date,State_License_Expiration_Date,DEA_Number,DEA_Expiration_Date,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Coverage_Limits,Malpractice_Exp,OIG_SAM_Cleared_YN,Adverse_Action_Disclosed_YN,Reassignment_855R_YN,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_Phone,Service_Fax,Correspondence_Address_1,Correspondence_City,Correspondence_State,Correspondence_Zip,Accepting_New_Medicare_Patients_YN,PCP_or_Specialist,Panel_ID_Or_IPA_Site_Code,EFT_588_On_File_YN'),
    required: [
      ...CORE_REQUIRED, 'Enrollment_Action', 'Payer_Program', 'SSN_Last4_Masked', 'Primary_Specialty_CMS',
      'State_License_State', 'State_License_Number', 'State_License_Expiration_Date', 'OIG_SAM_Cleared_YN',
      'Adverse_Action_Disclosed_YN', 'Correspondence_Address_1', 'Correspondence_City', 'Correspondence_State',
      'Correspondence_Zip', 'Accepting_New_Medicare_Patients_YN', 'PCP_or_Specialist',
    ],
    requiredWhen: {
      // A PTAN is issued after Medicare approval; MA/WellMed rosters ask for it.
      Medicare_PTAN: (r) => r.payer.payer_id !== 'medicare' || r.enrollment.enrollment_action !== 'Initial',
    },
    actionCodes: {
      Initial: 'Initial Enrollment', 'Add Location': 'Add Practice Location', Update: 'Change of Information',
      Reassignment: 'Reassignment (855R)', Recredential: 'Revalidation', Termination: 'Voluntary Termination',
    },
  },
};

export const PRESET_ORDER: ExportPreset[] = ['commercial', 'medicaid', 'tx_medicaid', 'medicare'];

/** Every column the app knows how to fill, A–Z: the choices in the layout editor. */
export const COLUMN_CATALOG: string[] = Object.keys(GETTERS).sort();

/** Template used for action codes when a payer has no roster template ('none'). */
const FALLBACK_TEMPLATE: ExportPreset = 'commercial';

export const TEMPLATE_LABELS: Record<PayerPreset, string> = {
  commercial: 'Commercial',
  medicaid: 'Medicaid (any state)',
  tx_medicaid: 'Texas Medicaid',
  medicare: 'Medicare & Medicare Advantage',
  none: 'Blank (add columns yourself)',
};

/** The template's starting layout for a payer ('none' = no columns). */
export const templateLayout = (preset: PayerPreset): { columns: string[]; required: string[] } =>
  preset === 'none' ? { columns: [], required: [] } : { columns: [...PRESETS[preset].columns], required: [...PRESETS[preset].required] };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'payer';

/**
 * This payer's own roster definition: its edited layout, or its template's columns.
 * Action codes and conditional rules come from the template. null when it has no columns.
 */
export function payerDef(payer: Payer): PresetDef | null {
  const base = PRESETS[payer.preset === 'none' ? FALLBACK_TEMPLATE : payer.preset];
  const layout = payer.layout ?? templateLayout(payer.preset);
  if (!layout.columns.length) return null;
  return {
    ...base,
    label: payer.state ? `${payer.name} (${payer.state})` : payer.name,
    fileStem: slug(payer.name),
    columns: layout.columns,
    required: layout.required,
    requiredWhen: Object.fromEntries(Object.entries(base.requiredWhen ?? {}).filter(([c]) => layout.columns.includes(c))),
  };
}
