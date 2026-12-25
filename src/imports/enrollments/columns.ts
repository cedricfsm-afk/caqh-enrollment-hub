import type { Enrollment, EnrollmentAction, EnrollmentStatus } from '../../core/model/types';

/** Fields one row of the file can fill. `header` is the template column name. */
export const IMPORT_FIELDS = [
  { key: 'individual_npi', header: 'Individual_NPI', label: 'Provider NPI', also: ['NPI', 'Provider NPI', 'Type 1 NPI', 'NPI Type 1', 'Rendering NPI', 'Individual NPI Number'] },
  { key: 'last_name', header: 'Provider_Last_Name', label: 'Provider last name', also: ['Last Name', 'Last', 'Legal Last Name', 'Surname'] },
  { key: 'first_name', header: 'Provider_First_Name', label: 'Provider first name', also: ['First Name', 'First', 'Legal First Name'] },
  { key: 'full_name', header: 'Provider_Name', label: 'Provider name (one column)', also: ['Provider', 'Provider Full Name', 'Full Name', 'Practitioner', 'Practitioner Name', 'Clinician'] },
  { key: 'location_name', header: 'Facility_Group_Name', label: 'Facility/Group name', also: ['Facility/Group', 'Facility', 'Facility Name', 'Group', 'Group Name', 'Location', 'Location Name', 'Service Location', 'Service Location Name', 'Practice', 'Practice Name', 'Clinic', 'Clinic Name'] },
  { key: 'group_npi', header: 'Group_NPI', label: 'Group NPI', also: ['Type 2 NPI', 'NPI Type 2', 'Facility NPI', 'Billing NPI', 'Organization NPI', 'Location NPI'] },
  { key: 'payer_name', header: 'Payer_Name', label: 'Payer', also: ['Payer', 'Payor', 'Payor Name', 'Insurance', 'Insurance Name', 'Insurance Company', 'Health Plan', 'Plan', 'Plan Name', 'Carrier', 'Network'] },
  { key: 'enrollment_action', header: 'Enrollment_Action', label: 'Action', also: ['Action', 'Request Type', 'Enrollment Type', 'Application Type', 'Action Type'] },
  { key: 'status', header: 'Status', label: 'Status', also: ['Enrollment Status', 'Application Status', 'Cred Status', 'Credentialing Status', 'Current Status'] },
  { key: 'date_submitted', header: 'Date_Submitted', label: 'Date submitted', also: ['Submitted', 'Submitted Date', 'Submission Date', 'Date Sent', 'Submitted On'] },
  { key: 'effective_date_requested', header: 'Effective_Date_Requested', label: 'Requested effective date', also: ['Requested Effective Date', 'Requested Date', 'Effective Date Request'] },
  { key: 'effective_date_actual', header: 'Effective_Date_Actual', label: 'Actual effective date', also: ['Actual Effective Date', 'Approved Effective Date', 'Par Effective Date'] },
  { key: 'tracking_ref_no', header: 'Tracking_Ref_No', label: 'Tracking / reference #', also: ['Tracking', 'Tracking Number', 'Tracking No', 'Reference', 'Reference Number', 'Reference No', 'Ref No', 'Ref Number', 'Tracking / Reference #', 'Case Number'] },
  { key: 'submission_channel', header: 'Submission_Channel', label: 'Submission channel', also: ['Channel', 'Submitted Via', 'Submission Method'] },
  { key: 'owner_analyst', header: 'Owner_Analyst', label: 'Owner / analyst', also: ['Owner', 'Analyst', 'Assigned To', 'Specialist', 'Owner / Analyst'] },
  { key: 'missing_items_note', header: 'Missing_Items_Note', label: 'Missing items', also: ['Missing Items', 'Missing Item'] },
  { key: 'next_follow_up', header: 'Next_Follow_Up', label: 'Next follow-up', also: ['Follow Up', 'Follow Up Date', 'Next Follow Up Date', 'Next Follow-Up'] },
  { key: 'recred_due', header: 'Recredential_Due', label: 'Recredentialing due', also: ['Recred Due', 'Recred Date', 'Recredentialing Date', 'Recredentialing Due Date', 'Revalidation Due', 'Revalidation Date', 'Revalidation Due Date'] },
] as const;

export type FieldKey = (typeof IMPORT_FIELDS)[number]['key'];
/** Field → 0-based column in the file. A field with no entry is not in the file. */
export type ColumnMap = Partial<Record<FieldKey, number>>;

/** The template leaves out the one-column name: it uses the last and first name columns. */
export const TEMPLATE_HEADERS = IMPORT_FIELDS.filter((f) => f.key !== 'full_name').map((f) => f.header);

/** Letters and digits only, lower case, no accents: how names and headers are compared. */
export const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');


/** Header reading for one kind of import: which column holds which field, and which row holds the headers. */
export function headerReader<K extends string>(fields: ReadonlyArray<{ key: K; header: string; label: string; also: readonly string[] }>) {
  const byHeader = new Map<string, K>(fields.flatMap((f) => [f.header, f.label, ...f.also].map((h) => [norm(h), f.key] as const)));
  /** Matches known headers. The first column wins when two have the same meaning. */
  const suggest = (headers: string[]): Partial<Record<K, number>> => {
    const map: Partial<Record<K, number>> = {};
    headers.forEach((h, i) => {
      const k = byHeader.get(norm(h));
      if (k && map[k] === undefined) map[k] = i;
    });
    return map;
  };
  /** 1-based header row: the one with the most known headers in the first 15 rows. 0 = the rows have no header. */
  const findRow = (rows: string[][]): number => {
    let best = 0;
    let row = 0;
    rows.slice(0, 15).forEach((r, i) => {
      const n = Object.keys(suggest(r ?? [])).length;
      if (n > best) { best = n; row = i + 1; }
    });
    if (row) return row;
    const first = rows.findIndex((r) => r?.some((c) => c.trim()));
    // Nothing known: a first row that holds an NPI is already data.
    return first < 0 || rows[first].some((c) => /^\d{10}$/.test(c.trim())) ? 0 : first + 1;
  };
  return { suggest, findRow };
}
const HEADERS = headerReader<FieldKey>(IMPORT_FIELDS);
export const suggestColumns: (headers: string[]) => ColumnMap = HEADERS.suggest;
export const findHeaderRow = HEADERS.findRow;

/** What is still missing before rows can be matched, or null when ready. */
export function columnsProblem(m: ColumnMap): string | null {
  const has = (k: FieldKey) => m[k] !== undefined;
  if (!has('individual_npi') && !has('full_name') && !has('last_name')) return 'Choose the column with the provider NPI or name.';
  if (!has('payer_name')) return 'Choose the column with the payer.';
  return null;
}

export const STATUS_WORDS: Record<string, EnrollmentStatus> = {
  draft: 'Draft', notstarted: 'Draft', submitted: 'Submitted', inreview: 'In Review', underreview: 'In Review', inprocess: 'In Review', inprogress: 'In Review',
  infoneeded: 'Info Needed', informationneeded: 'Info Needed', moreinfoneeded: 'Info Needed', moreinformationneeded: 'Info Needed', additionalinformationneeded: 'Info Needed', missinginformation: 'Info Needed',
  contractsent: 'Contract Sent', contracting: 'Contract Sent', pendingcontract: 'Contract Sent',
  approved: 'Approved', loaded: 'Loaded', approvedandloaded: 'Loaded', denied: 'Denied',
};
export const ACTION_WORDS: Record<string, EnrollmentAction> = {
  initial: 'Initial', initialenrollment: 'Initial', initialcredentialing: 'Initial', new: 'Initial', newenrollment: 'Initial',
  addlocation: 'Add Location', update: 'Update', reassignment: 'Reassignment', recredential: 'Recredential', recredentialing: 'Recredential', recred: 'Recredential',
  termination: 'Termination', terminate: 'Termination', term: 'Termination',
};

export type WordField = 'status' | 'enrollment_action';
/** `status:pending` → the app's word the user picked; '' = treat as blank. */
export type WordMap = Record<string, string>;
export const wordKey = (f: WordField, text: string): string => `${f}:${norm(text)}`;

/** The app's word for a status or action in the file, or undefined when the user still has to pick. */
export function readWord(f: WordField, text: string, words: WordMap): string | undefined {
  if (!text.trim()) return '';
  const known = (f === 'status' ? STATUS_WORDS : ACTION_WORDS)[norm(text)];
  return known ?? words[wordKey(f, text)];
}

export const DATE_FIELDS = ['date_submitted', 'effective_date_requested', 'effective_date_actual', 'next_follow_up', 'recred_due'] as const;
export const TEXT_FIELDS = ['tracking_ref_no', 'submission_channel', 'owner_analyst', 'missing_items_note'] as const;
export type EnrollmentField = WordField | (typeof DATE_FIELDS)[number] | (typeof TEXT_FIELDS)[number];
export const labelFor = (k: FieldKey): string => IMPORT_FIELDS.find((f) => f.key === k)!.label;
export type EnrollmentPatch = Partial<Pick<Enrollment, EnrollmentField>>;
