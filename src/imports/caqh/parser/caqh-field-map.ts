import type { Provider } from '../../../core/model/types';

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
const money = (s: string) => s.replace(/[$,\s]/g, '').replace(/\.00$/, '');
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

/*
 * Real CAQH ProView "print profile" layout (Chrome "Save as PDF" of the
 * ProView profile page). Labels sit in a bold font in two label columns,
 * values sit to their right; section titles are upper case.
 */
export type ProviewSection =
  | 'prepare' | 'personal' | 'ids' | 'education' | 'training' | 'specialty' | 'certification'
  | 'locations' | 'hospital' | 'credentialing' | 'insurance' | 'work' | 'disclosures' | 'references';

export const PROVIEW_SECTIONS: Record<ProviewSection, string[]> = {
  prepare: ['PREPARE'],
  personal: ['PERSONAL INFORMATION'],
  ids: ['PROFESSIONAL IDENTIFICATION NUMBERS'],
  education: ['EDUCATION'],
  training: ['TRAINING INFORMATION', 'PROFESSIONAL TRAINING'],
  specialty: ['SPECIALTY INFORMATION'],
  certification: ['CERTIFICATION INFORMATION'],
  locations: ['PRACTICE LOCATIONS'],
  hospital: ['HOSPITAL AFFILIATIONS'],
  credentialing: ['CREDENTIALING INFORMATION'],
  insurance: ['INSURANCE INFORMATION'],
  work: ['WORK HISTORY INFORMATION'],
  disclosures: ['DISCLOSURE INFORMATION'],
  references: ['REFERENCES INFORMATION'],
};

/** Page header printed on every ProView page. */
export const PROVIEW_HEADER = {
  caqhId: /Provider CAQH ID\s*:\s*(\d{5,10})/i,
  attestDate: /Attestation Date\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i,
};

/** Labels in the ProView layout, per field (matched ignoring case, spaces and punctuation). */
export const PROVIEW_LABELS = {
  firstName: ['First Name'],
  lastName: ['Last Name'],
  middleName: ['Middle Name'],
  suffix: ['Suffix'],
  gender: ['Gender Identity', 'Gender'],
  dob: ['Birth Date', 'Date of Birth'],
  ssn: ['Social Security Number'],
  npi: ['Individual NPI'],
  degree: ['Degree'],
  licenseState: ['License State'],
  licenseNumber: ['License Number'],
  licenseType: ['License Type'],
  licenseStatus: ['License Status'],
  /** Statuses that mean the license is not in force. */
  inactiveStatus: /\b(inactive|expired|lapsed|revoked|suspended|surrendered|retired|cancel+ed|closed|denied)\b/i,
  licensePractice: ['Do you currently practice in this state?'],
  licenseIssue: ['Issue Date'],
  licenseExp: ['Expiration Date'],
  deaHave: ['Do you have a DEA Registration Certificate?'],
  deaNumber: ['DEA Number', 'DEA Registration Number', 'Registration Number'],
  deaExp: ['Expiration Date'],
  deaEnd: ['Do you have a CDS Registration Certificate?'],
  ecfmgHave: ['Do you have a Educational Commission for Foreign Medical Graduates (ECFMG) Number?', 'Do you have an ECFMG Number?'],
  school: ['Professional School', 'Medical School'],
  gradDate: ['Graduation Date', 'Professional School End Date'],
  residencyEnd: ['Residency End Date', 'Internship/Residency End Date'],
  primarySpecialty: ['Primary Specialty'],
  boardCertified: ['Board Certified?'],
  boardName: ['Name of Certifying Board'],
  boardExp: ['Expiration Date'],
  secondarySpecialty: ['Do you have a Secondary Specialty?'],
  policyNumber: ['Policy Number'],
  carrier: ['Carrier/Self Insured Name'],
  perClaim: ['Amount of coverage per occurrence'],
  aggregate: ['Amount of coverage aggregate'],
  policyExp: ['Current Expiration Date'],
  policyEffective: ['Current Effective Date'],
  locStart: ['General Information'],
  locName: ['Practice Name'],
  locStreet1: ['Street 1'],
  locStreet2: ['Street 2'],
  locCity: ['City'],
  locState: ['State'],
  locZip: ['Zip Code'],
  locPhone: ['Appointment Phone Number', 'Phone Number'],
  locMailing: ['Mailing Address'],
  jobName: ['Practice/Employer Name'],
  jobDept: ['Department'],
  jobStart: ['Start Date'],
  jobEnd: ['End Date'],
  jobCurrent: ['Is this your current employer?'],
  jobLeftWhy: ['Reason for departure'],
  gapStart: ['Employment Gap Record'],
  gapExplain: ['Gap Explanation'],
  workEnd: ['Military', 'Have you ever served or are you currently serving in the United States Military?'],
  activeLocations: 'Active Locations',
  archivedLocations: 'Archived Locations',
};

/*
 * CAQH "Provider Application" PDF (a filled paper form, footer "Std. App. v6.0").
 * Values are printed above these small labels. Matched ignoring case, spaces and
 * punctuation (so "CITY*" is "city"); a RegExp is tested on that squashed text.
 */
export const STD_APP_HEADER = {
  caqhId: /CAQH Provider ID\s*:\s*(\d{5,10})/i,
  attestDate: /Last Attestation\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i,
};
export const STD_APP_LABELS = {
  lastName: 'lastname', firstName: 'firstname', middleName: 'middlename', middleInitial: 'mi', suffix: 'suffixjriii',
  providerType: 'providertype', otherNames: 'haveyoueverusedanothername', male: 'male', female: 'female', dob: 'dateofbirth', ssn: 'ssn',
  birthCity: 'cityofbirth', birthState: 'stateof', birthCountry: 'countryof', homeStreet: 'street', homeEmail: 'email',
  number: /^number(street)?$/, suite: /^(apt)?suitebuilding$/, address: 'address', city: 'city', state: 'state', zip: /^(zip|zippostal|postal)code$/,
  phone: 'telephone', fax: 'fax', email: 'emailaddress',
  deaNumber: 'federaldeanumber', deaIssue: 'deaissuedate', deaState: 'deastateofregistration', deaExp: 'deaexpirationdate',
  cdsNumber: 'cdscertificatenumber', cdsIssue: 'cdsissuedate', cdsState: 'cdsstateofregistration', cdsExp: 'cdsexpirationdate',
  licenseNumber: 'statelicensenumber', licenseState: 'licenseissuingstate', licenseIssue: 'licenseissuedate', licenseExp: 'licenseexpirationdate',
  licensePractice: 'currentlypracticinginthisstate', licenseStatus: 'licensestatuscode', licenseType: 'licensetype',
  medicare: 'icipatingmedicare', medicareNumber: 'medicarenumber', upin: 'upin', medicaid: 'icipatingmedicaid', medicaidNumber: 'medicaidnumber',
  npi: /^nationalprovideridentification/, ecfmgNumber: /^ecfmgnumber/, ecfmgIssue: /^ecfmgcertificateissuedate/,
  usGraduate: 'usorcanadiangraduate', nonUsGraduate: 'nonuscanadiangraduate', fifthPathway: 'fifthpathwaygraduate',
  school: 'canadianschool', foreignSchool: 'officialnameofnonusprofessionalschool', schoolStart: 'startdate', schoolEnd: 'enddategraduationdate',
  schoolDegree: 'degreeawarded', schoolCompleted: 'graduateeducationatthis', residency: 'residency',
  specialty: 'specialty', boardCertified: 'certified', certifyingBoard: 'certifying', boardExp: 'expirationdate',
  practicingHere: 'practicingat', practiceName: /^physiciangrouppracticename/, w9Name: /^groupcorporatename/, correspondence: 'correspon',
  officeEmail: 'officeemailaddress', useIndividual: 'useindividual', useGroup: 'usegroup', groupTaxId: 'grouptaxid',
  payableTo: 'checkpayableto', phoneCoverage: '247phonecoverage', newPatients: 'acceptnewpatientsintothispractice', ada: /^doesthisofficemeetada/,
  hospital: 'hospital', hospitalName: 'hospitalname', hospitalStart: 'affiliationstartdate', hospitalEnd: 'affiliationenddate', privileges: /^admittingprivilegestatus/,
  carrier: 'carrierorselfinsuredname', selfInsured: 'selfinsured', policyOriginal: 'originaleffectivedate', policyEffective: 'effectivedate', policyExp: 'expirationdate',
  perClaim: 'amountofcoverageperoccurrence', aggregate: 'amountofcoverageaggregate', policyNumber: 'policynumber', individual: 'individual', shared: 'shared',
  military: /^dutyormilitaryreserve/, jobName: 'practiceemployername', jobStart: 'startdate', jobEnd: 'enddate', jobLeftWhy: /^reasonfordeparture/,
  gapStart: 'gapstartdate', gapEnd: 'gapenddate', referenceType: /^providertypecode/,
} satisfies Record<string, string | RegExp>;
