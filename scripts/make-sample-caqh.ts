// Generates synthetic CAQH-style provider summary PDFs for tests and the
// "Download sample CAQH PDF" button. All people and numbers are fictional.
import { pathToFileURL } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface FixtureProvider {
  personal: Record<string, string>;
  ids: Record<string, string>;
  locations: Array<Record<string, string>>;
  education: Record<string, string>;
  malpractice: Record<string, string>;
  disclosures: Record<string, string>;
}

export const SECTIONS = {
  personal: 'Personal Information',
  ids: 'Professional IDs',
  locations: 'Practice Locations',
  education: 'Education & Training',
  malpractice: 'Malpractice Insurance',
  disclosures: 'Disclosures',
} as const;

export const SAMPLE_A: FixtureProvider = {
  personal: {
    'Last Name': 'SAMPLE-Castillo', 'First Name': 'Marisol', 'Middle Name': 'R', Suffix: '',
    Degree: 'MD', Gender: 'Female', 'Date of Birth': '03/22/1981', 'Social Security Number': '900-77-1234',
  },
  ids: {
    'NPI Number (Type 1)': '1234567893', 'CAQH Provider ID': '90001234', 'Last Attestation Date': '10/01/2026',
    'Primary Taxonomy': '207R00000X', 'Primary Specialty': 'Internal Medicine', 'License State': 'TX',
    'License Number': 'S12345', 'License Issue Date': '07/01/2009', 'License Expiration Date': '08/31/2027',
    'DEA Number': 'FC1234563', 'DEA Expiration Date': '05/31/2028',
  },
  locations: [
    { 'Practice Name': 'SAMPLE Hill Country Internal Medicine', Address: '500 Sample Rd Ste 100', 'City/State/ZIP': 'San Antonio, TX 78229', Phone: '(210) 555-0300' },
    { 'Practice Name': 'SAMPLE Hill Country – Boerne', Address: '12 Example St', 'City/State/ZIP': 'Boerne, TX 78006', Phone: '(830) 555-0301' },
  ],
  education: {
    'Medical School': 'Sample State University School of Medicine', 'Graduation Year': '2006',
    'Residency Completion Year': '2009', 'Board Certified': 'Yes', 'Certifying Board': 'ABIM',
    'Board Certification Expiration': '12/31/2030',
  },
  malpractice: {
    Carrier: 'Sample Mutual Insurance', 'Policy Number': 'SMI-7781', 'Per Claim Amount': '$1,000,000',
    'Aggregate Amount': '$3,000,000', 'Expiration Date': '01/01/2027',
  },
  disclosures: { 'Adverse Action Disclosed': 'No' },
};

export const SAMPLE_B: FixtureProvider = {
  ...SAMPLE_A,
  personal: { ...SAMPLE_A.personal, 'Last Name': 'SAMPLE-Patel', 'First Name': 'Rohan', 'Middle Name': '', Gender: 'Male', 'Date of Birth': '11/05/1987', 'Social Security Number': '900-88-5678' },
  ids: { ...SAMPLE_A.ids, 'NPI Number (Type 1)': '1987654328', 'CAQH Provider ID': '90005678', 'License Number': 'S67890', 'DEA Number': 'BP5678901' },
  locations: [SAMPLE_A.locations[0]],
};

export async function makeCaqhPdf(p: FixtureProvider, opts: { omit?: string[] } = {}): Promise<Uint8Array> {
  const omit = new Set(opts.omit ?? []);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([612, 792]);
  let y = 740;
  const line = (text: string, f = font, size = 10) => {
    if (y < 60) { page = doc.addPage([612, 792]); y = 740; }
    page.drawText(text, { x: 54, y, size, font: f, color: rgb(0, 0, 0) });
    y -= size + 6;
  };
  const kv = (o: Record<string, string>) => {
    for (const [k, v] of Object.entries(o)) if (!omit.has(k)) line(`${k}: ${v}`);
  };
  line('CAQH ProView Provider Data Summary (SAMPLE)', bold, 14);
  y -= 6;
  for (const [key, title] of Object.entries(SECTIONS) as Array<[keyof FixtureProvider, string]>) {
    line(title, bold, 12);
    const v = p[key];
    if (Array.isArray(v)) v.forEach((loc, i) => { line(`Location ${i + 1}`, bold); kv(loc); });
    else kv(v);
    y -= 8;
    if (key === 'locations') { page = doc.addPage([612, 792]); y = 740; } // force 2 pages
  }
  return doc.save();
}

/*
 * Synthetic copy of the real CAQH ProView "print profile" layout (Chrome
 * "Save as PDF"): bold labels in columns x=32 / x=317, values at x=175 / x=460,
 * upper-case section titles, a provider header on top of every page and an
 * "about:blank" footer. Labels and values may wrap onto a second line.
 * Every person, number and place here is fictional.
 */
export type ProviewRow =
  | { h: string } // section title or sub-heading (value font)
  | { b: string } // sub-heading printed in the label font
  | { r: Array<[string, string]> } // up to 2 label/value pairs; "\n" wraps a line
  | { q: string; a: string }; // long disclosure question, answer at x=507

export interface ProviewSample {
  headerName: string;
  caqhId: string;
  attestDate: string;
  rows: ProviewRow[];
}

const loc = (name: string, street: string, city: string, zip: string, phone: string, billing = false): ProviewRow[] => [
  { h: 'General Information :' },
  { r: [['Confirmed Date :', '01/02/2026']] },
  { r: [['Office Type :', 'Primary Practice'], ['Providers\'s Start Date :', '1/1/2024']] },
  { r: [['Will you continue to practice at this\nlocation', 'Yes']] },
  { r: [['Supervising Physician Name :', 'Sam Example']] },
  { r: [['Supervising Physician NPI :', '1234567893']] },
  { r: [['Practice Name :', name]] },
  { r: [['Street 1 :', street]] },
  { r: [['Street 2 :', ''], ['Country :', 'United States']] },
  { r: [['City :', city], ['State :', 'TX']] },
  { r: [['County :', 'Sample County'], ['Province :', '']] },
  { r: [['Zip Code :', zip], ['Email Address :', 'office@example.test']] },
  { r: [['Can general correspondence be sent to\nthis location?', 'Yes']] },
  { r: [['Mailing Address :', '']] },
  { r: [['Street1 :', 'PO Box 1'], ['Street1 :', '']] },
  { r: [['City :', 'Mailtown'], ['State :', 'TX']] },
  { r: [['Country :', 'United States'], ['Zip Code :', '79000']] },
  { r: [['Do you have an organization (Type 2)\nNPI? :', 'Yes'], ['Organization (Type 2) NPI :', '1987654328']] },
  { r: [['Group Medicaid Number :', 'GM900001'], ['Group Medicare Number :', '']] },
  { r: [['Phone Numbers :', '']] },
  { r: [['Appointment Phone Number :', phone], ['Phone Extention :', '']] },
  { r: [['Fax Number :', '210-555-0199']] },
  { r: [['Phone Coverage :', '']] },
  { r: [['Does this location provide\n24hour/7day a week phone coverage?:', 'No']] },
  { r: [['Phone Coverage Type :', 'Answering Service']] },
  { r: [['Tax Information :', '']] },
  { r: [['Practice Name as it appears on the W-9\n:', `${name} LLC`]] },
  { r: [['Tax ID :', '900000001'], ['Type of Tax ID :', 'Group']] },
  { r: [['Group Name :', '']] },
  { r: [['Office Hours :', '']] },
  { h: 'Monday' },
  { r: [['Start Time :', '8:00 AM'], ['End Time :', '5:00 PM']] },
  { h: 'Tuesday' },
  { r: [['Start Time :', '8:00 AM'], ['End Time :', '12:00 PM']] },
  { h: 'Saturday' },
  { r: [['Start Time :', 'None'], ['End Time :', 'None']] },
  { r: [['Patients :', '']] },
  { r: [['Do you accept new patients at this\npractice location?', 'Yes']] },
  { r: [['Office Manager or Business Staff Contact :', '']] },
  { r: [['First Name :', 'Pat'], ['Last Name :', 'Example']] },
  { r: [['Phone Number :', '210-555-0150'], ['Fax Number :', '210-555-0151']] },
  { r: [['E-mail Address :', 'pat@example.test']] },
  { r: [['Billing Contact :', '']] },
  ...(billing ? [
    { r: [['Office Manager & Billing Contact are\nsame ?', 'No']] },
    { r: [['First Name :', 'Bill'], ['Middle Name :', '']] },
    { r: [['Last Name :', 'Sample'], ['Street 1 :', '77 Billing Way']] },
    { r: [['Street 2 :', 'Ste 5'], ['City :', 'Billtown']] },
    { r: [['State:', 'TX'], ['Province :', '']] },
    { r: [['Country :', 'United States'], ['Zip Code :', '79100']] },
  ] as ProviewRow[] : [{ r: [['Office Manager & Billing Contact are\nsame ?', 'Yes']] }] as ProviewRow[]),
  { r: [['Payment and Remittance :', '']] },
  { r: [['Billing department name :', name], ['Check Payable to :', name]] },
  { r: [['Office Manager & Payee Contact are\nsame ?', 'Yes']] },
  { r: [['Accessibility :', '']] },
  { r: [['Does this office provide handicapped accessibility ?', 'Yes']] },
];

const policy = (no: string, carrier: string, exp: string, occ: string, agg: string): ProviewRow[] => [
  { r: [['Policy Number :', no]] },
  { r: [['Covered Practice Locations :', 'SAMPLE Example Pediatrics PA']] },
  { r: [['Current Effective Date :', '01/01/2026']] },
  { r: [['Current Expiration Date :', exp]] },
  { r: [['Carrier/Self Insured Name :', carrier]] },
  { r: [['Street 1 :', '1 Insurance Way'], ['Street 2 :', '']] },
  { r: [['City :', 'Austin'], ['Province :', '']] },
  { r: [['Type of coverage :', 'Occurrence']] },
  { r: [['Amount of coverage per occurrence :', occ], ['Amount of coverage aggregate :', agg]] },
  { r: [['Individual Coverage :', 'Yes']] },
  { r: [['Self-Insured?', 'No']] },
];

export const PROVIEW_SAMPLE: ProviewSample = {
  headerName: 'SAMPLE-Rivera Jordan',
  caqhId: '90007777',
  attestDate: '10/15/2026',
  rows: [
    { h: 'PREPARE' },
    { r: [['Provider Type:', 'Advanced Practice Nurse'], ['Practice Setting:', 'Inpatient/Outpatient or Outpatient\nOnly']] },
    { r: [['Primary Practice State:', 'TX']] },
    { h: 'PERSONAL INFORMATION' },
    { h: 'Name' },
    { r: [['First Name :', 'Jordan'], ['Middle Name :', 'Q']] },
    { r: [['Last Name :', 'SAMPLE-Rivera'], ['Suffix :', '']] },
    { r: [['Have you used other names?', 'No']] },
    { h: 'Home Address' },
    { r: [['Street 1 :', '1 Fake Home Ln'], ['Street 2 :', '']] },
    { r: [['City :', 'Sampleton'], ['State :', 'TX']] },
    { r: [['Country :', 'United States'], ['Province :', '']] },
    { r: [['County :', 'Sample County'], ['Zip Code :', '79001']] },
    { h: 'Mailing Address' },
    { r: [['Is Mailing address and Home Address\nSame?', 'No']] },
    { r: [['Street 1 :', 'PO Box 77'], ['Street 2 :', '']] },
    { r: [['City :', 'Mailville'], ['State :', 'TX']] },
    { r: [['County :', ''], ['Zip Code :', '79002']] },
    { r: [['Correspondence Telephone :', '806-555-0110'], ['Correspondence Fax :', '']] },
    { h: 'Primary Method of Contact' },
    { r: [['Primary E-mail Address :', 'jordan@example.test'], ['Personal E-Mail Address :', 'other@example.test']] },
    { h: 'Phone Numbers' },
    { r: [['Home Phone :', ''], ['Personal Cell Phone :', '806-555-0111']] },
    { h: 'Personal Identification Numbers' },
    { r: [['Social Security Number :', '900-55-4321']] },
    { r: [['Foreign National Identification\nNumber :', ''], ['FNIN Country of Issue :', '']] },
    { r: [['Do you have an Individual (Type 1)\nNational Provider Identifier (NPI)?', 'Yes'], ['Individual NPI :', '1234567893']] },
    { h: 'Demographics' },
    { r: [['Gender Identity:', 'Female']] },
    { r: [['Birth Date :', '04/09/1985'], ['Birth City :', 'Sampleville']] },
    { r: [['Birth State :', 'TX'], ['Birth Country :', 'United States']] },
    { r: [['Are you a US Citizen :', 'Yes'], ['Citizenship Country :', 'United States']] },
    { h: 'PROFESSIONAL IDENTIFICATION NUMBERS' },
    { h: 'Professional License' },
    { r: [['License State :', 'TX'], ['Do you currently practice in this state?', 'Yes']] },
    { r: [['License Number :', '900111'], ['License Type :', 'RN']] },
    { r: [['License Status :', 'Active']] },
    { r: [['Issue Date :', ''], ['Expiration Date :', '06/30/2031']] },
    { r: [['License State :', 'TX'], ['Do you currently practice in this state?', 'Yes']] },
    { r: [['License Number :', 'AP90022'], ['License Type :', 'APN']] },
    { r: [['License Status :', '']] },
    { r: [['Issue Date :', '03/01/2015'], ['Expiration Date :', '06/30/2031']] },
    { r: [['License State :', 'OK'], ['Do you currently practice in this state?', 'No']] },
    { r: [['License Number :', 'OK90033'], ['License Type :', 'APN']] },
    { r: [['License Status :', 'Inactive']] },
    { r: [['Issue Date :', '01/01/2012'], ['Expiration Date :', '01/01/2032']] },
    { r: [['License State :', 'NM'], ['Do you currently practice in this state?', 'No']] },
    { r: [['License Number :', 'NM90044'], ['License Type :', 'RN']] },
    { r: [['License Status :', '']] },
    { r: [['Issue Date :', '01/01/2012'], ['Expiration Date :', '01/01/2020']] },
    { h: 'DEA Registration' },
    { r: [['Do you have a DEA Registration\nCertificate?', 'No']] },
    { r: [['Reason For Not Having DEA :', 'I am not required to prescribe per my specialty']] },
    { h: 'Controlled Dangerous Substance (CDS) Registration' },
    { r: [['Do you have a CDS Registration\nCertificate?', 'No']] },
    { h: 'Medicare' },
    { r: [['Are you a participating Medicare\nprovider?', 'No']] },
    { h: 'Medicaid' },
    { r: [['Are you a participating Medicaid\nprovider?', 'No']] },
    { h: 'ECFMG' },
    { r: [['Do you have a Educational Commission for Foreign Medical Graduates (ECFMG)\nNumber?', 'No']] },
    { h: 'EDUCATION' },
    { r: [['Graduate Type :', 'US/Canada Graduate']] },
    { h: 'Professional School Information' },
    { r: [['Country :', 'United States'], ['State :', 'TX']] },
    { r: [['County :', 'Sample County']] },
    { r: [['Professional School :', 'Sample State University, Health\nScience Center']] },
    { r: [['Street 1 :', '1 University Ave'], ['Street 2 :', '']] },
    { r: [['City :', 'Collegetown'], ['Province :', '']] },
    { r: [['Zip Code :', '79003']] },
    { r: [['Degree :', 'Master of Science in Nursing (MSN)']] },
    { r: [['Professional School Start Date :', '08/2008'], ['Professional School End Date :', '05/2010']] },
    { r: [['Did you complete your professional\neducation at this school?', 'Yes'], ['Graduation Date :', '05/15/2010']] },
    { h: 'TRAINING INFORMATION' },
    { r: [['Cultural Competency Training :', '']] },
    { h: 'SPECIALTY INFORMATION' },
    { h: 'Primary Specialty' },
    { r: [['Primary Specialty :', 'Nurse Practitioner, Pediatrics (363LP0200X)']] },
    { r: [['Board Certified?', 'Yes']] },
    { r: [['Name of Certifying Board :', 'Sample Pediatric Nursing Board']] },
    { r: [['Certification Number :', '9000001']] },
    { r: [['Initial Certification Date :', '6/1/2011'], ['Does your board certification have an\nexpiration date?', 'Yes']] },
    { r: [['Expiration Date :', '1/31/2030'], ['Last Recertification Date :', '1/31/2025']] },
    { r: [['Do you wish to be listed in the directory under this primary specialty? By HMO\nDo you wish to be listed in the directory under this primary specialty? By PPO\nDo you wish to be listed in the directory under this primary specialty? By POS', 'Yes\nYes\nNo']] },
    { h: 'Secondary Specialty' },
    { r: [['Do you have a Secondary Specialty?', 'No']] },
    { h: 'CERTIFICATION INFORMATION' },
    { r: [['Do you have Certifications? :', 'No']] },
    { h: 'PRACTICE LOCATIONS' },
    { b: 'Active Locations' },
    ...loc('SAMPLE Example Pediatrics PA', '100 Sample Rd Ste 200', 'Sampleburg', '79990-1111', '940-555-0100', true),
    ...loc('SAMPLE Kids Urgent Care- North', '22 Example Blvd', 'Exampleton', '79991', '817-555-0101'),
    { b: 'Archived Locations' },
    ...loc('SAMPLE Old Clinic', '9 Gone St', 'Oldtown', '79992', '940-555-0102'),
    { h: 'HOSPITAL AFFILIATIONS' },
    { r: [['Do you have admitting privileges at one or more hospitals?', 'No']] },
    { h: 'CREDENTIALING INFORMATION' },
    { r: [['First Name :', 'Cred'], ['Middle Name :', '']] },
    { r: [['Last Name :', 'Contact'], ['Street 1 :', '100 Sample Rd']] },
    { r: [['Street 2 :', 'Ste 200'], ['City :', 'Sampleburg']] },
    { r: [['State :', 'TX'], ['Zip Code :', '79990']] },
    { r: [['Phone Number :', '940-555-0130'], ['Fax Number :', '']] },
    { r: [['Email Address :', 'cred@example.test']] },
    { r: [['Primary Credentialing Contact :', 'Yes']] },
    { r: [['Location Type :', 'PracticeLocation'], ['Location :', 'SAMPLE Example Pediatrics PA']] },
    { h: 'INSURANCE INFORMATION' },
    ...policy('n/a', 'SAMPLE County Hospital District', '12/31/2027', '$100,000.00', '$300,000.00'),
    ...policy('SMP-1234567', 'SAMPLE Mutual Liability', '06/01/2027', '$1,000,000.00', '$3,000,000.00'),
    ...policy('SMP-0000001', 'SAMPLE Old Carrier', '06/01/2020', '$500,000.00', '$1,000,000.00'),
    { h: 'WORK HISTORY INFORMATION' },
    { h: 'Employment Information Record' },
    { r: [['Practice/Employer Name :', 'SAMPLE Example Pediatrics PA'], ['Department :', 'Pediatrics']] },
    { r: [['Street 1 :', '100 Sample Rd'], ['Street 2 :', 'Ste 200']] },
    { r: [['City :', 'Sampleburg'], ['State :', 'TX']] },
    { r: [['Province :', ''], ['Zip Code :', '79990']] },
    { r: [['Start Date :', '07/2019']] },
    { r: [['Is this your current employer?', 'Yes']] },
    { r: [['Practice/Employer Name :', 'SAMPLE Children\'s Hospital,\nPLLC'], ['Department :', '']] },
    { r: [['Start Date :', '06/2010']] },
    { r: [['Is this your current employer?', 'No']] },
    { r: [['End Date :', '08/2018'], ['Reason for departure :', 'new career']] },
    { h: 'Employment Gap Record :' },
    { r: [['Start Date:', '09/2018'], ['End Date:', '06/2019']] },
    { r: [['Gap Explanation:', 'Academic/Training leave']] },
    { h: 'Military :' },
    { r: [['Have you ever served or are you\ncurrently serving in the United States\nMilitary?', 'No']] },
    { r: [['Are you currently on active military\nduty?', 'No']] },
    { h: 'REFERENCES INFORMATION' },
    { r: [['Provider Type :', 'Nurse Practitioner']] },
    { r: [['First Name :', 'Pat'], ['Middle Name :', '']] },
    { r: [['Last Name :', 'Reference']] },
    { r: [['Street 1 :', '5 Ref Rd'], ['Street 2 :', '']] },
    { r: [['City:', 'Reftown'], ['State :', 'TX']] },
    { r: [['Province :', ''], ['Zip Code :', '79004']] },
    { r: [['Phone Number :', '806-555-0120']] },
    { r: [['Start Date :', '01/2000']] },
    { r: [['Provider Type :', 'Physician']] },
    { r: [['First Name :', 'Lee'], ['Middle Name :', '']] },
    { r: [['Last Name :', 'Second']] },
    { r: [['Phone Number :', '806-555-0121']] },
    { h: 'DISCLOSURE INFORMATION' },
    { h: 'Licensure :' },
    { q: '1. Has your license to practice in your profession ever been denied, suspended, revoked, restricted, voluntarily surrendered while under\ninvestigation, or have you ever been subject to a consent order, probation or any conditions or limitations by any state licensing board?', a: 'No' },
    { q: '2. Have you ever received a reprimand or been fined by any state licensing board?', a: 'No' },
    { q: '20. Are you unable to perform the essential functions of a practitioner in your area of practice, with or without reasonable accommodation?', a: 'No' },
  ],
};

export async function makeProviewPdf(s: ProviewSample = PROVIEW_SAMPLE): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const SIZE = 7.4, STEP = 8, TOP = 758, BOTTOM = 40;
  const pages: ReturnType<typeof doc.addPage>[] = [];
  let page = doc.addPage([612, 792]);
  pages.push(page);
  let y = TOP;
  const text = (t: string, x: number, yy: number, f = font) => { if (t) page.drawText(t, { x, y: yy, size: SIZE, font: f, color: rgb(0, 0, 0) }); };
  const need = (lines: number) => {
    if (y - (lines - 1) * STEP >= BOTTOM) return;
    page = doc.addPage([612, 792]);
    pages.push(page);
    y = TOP;
  };
  for (const row of s.rows) {
    if ('h' in row || 'b' in row) {
      need(1);
      text('h' in row ? row.h : row.b, 32, y, 'h' in row ? font : bold);
      y -= STEP;
    } else if ('q' in row) {
      const q = row.q.split('\n');
      need(q.length);
      q.forEach((l, i) => text(l, 32, y - i * STEP, bold));
      text(row.a, 507, y);
      y -= q.length * STEP;
    } else {
      const parts = row.r.map(([l, v]) => [l.split('\n'), v.split('\n')]);
      const h = Math.max(...parts.flatMap(([l, v]) => [l.length, v.length]));
      need(h);
      parts.forEach(([l, v], col) => {
        l.forEach((t, i) => text(t, col ? 317 : 32, y - i * STEP, bold));
        v.forEach((t, i) => text(t, col ? 460 : 175, y - i * STEP));
      });
      y -= h * STEP;
    }
  }
  const head = `Provider Name : ${s.headerName}, Provider CAQH ID : ${s.caqhId}, Attestation Date : ${s.attestDate}`;
  pages.forEach((p, i) => {
    p.drawText('12/21/26, 9:33 AM', { x: 24, y: 770, size: 6, font });
    p.drawText(head, { x: 201, y: 770, size: 6, font });
    p.drawText('about:blank', { x: 24, y: 17, size: 6, font });
    p.drawText(`${i + 1}/${pages.length}`, { x: 570, y: 17, size: 6, font });
  });
  return doc.save();
}

/*
 * Synthetic copy of CAQH's "Provider Application" PDF (footer "Std. App. v6.0"):
 * a filled paper form. Values are printed in their own font just ABOVE each small
 * label, tick boxes are an "X" left of YES / NO, and extra locations, policies and
 * jobs go on supplemental pages. Only the labels the importer needs are drawn, at
 * the positions of the real form. Every person, number and place is fictional.
 */
export type FormCell = [x: number, y: number, text: string, kind?: 'value' | 'note'];
export interface FormPage { header: boolean; cells: FormCell[] }

const V = 'value' as const;
/** NUMBER / CITY / STATE / ZIP rows; the value rows sit 12pt above the labels. */
const formAddress = (y: number, [street, suite, city, state, zip]: string[], x = 105): FormCell[] => [
  [x - 2, y + 12, street, V], [500, y + 12, suite, V], [x, y, 'NUMBER*'], [x + 98, y, 'STREET*'], [502, y, 'SUITE/BUILDING'],
  [x - 2, y - 20, city, V], [450, y - 20, state, V], [499, y - 20, zip, V], [x, y - 32, 'CITY*'], [454, y - 32, 'STATE*'], [502, y - 32, 'ZIP CODE*'],
];
const contactLines = (y: number, [last, first, phone, fax, email]: string[]): FormCell[] => [
  [103, y + 12, last, V], [105, y, 'LAST NAME*'], [103, y - 18, first, V], [105, y - 30, 'FIRST NAME*'], [568, y - 30, 'M.I.'],
  [103, y - 50, phone, V], [284, y - 50, fax, V], [105, y - 62, 'TELEPHONE*'], [286, y - 62, 'FAX'],
  [103, y - 81, email, V], [105, y - 93, 'E-MAIL ADDRESS'],
];
const yesNo = (y: number, xYes: number, xNo: number, answer: string): FormCell[] => [
  [xYes, y, 'YES'], [xNo, y, 'NO'], ...(answer ? [[(answer === 'Yes' ? xYes : xNo) - 15, y - 4, 'X', V] as FormCell] : []),
];

interface FormLocation {
  no: number; practicing: string; start: string; name: string; w9: string; address: string[]; phone: string; fax: string; email: string;
  taxId: string; taxIdUse: 'INDIVIDUAL' | 'GROUP'; individualTaxId?: string; manager: string[]; billing?: { contact: string[]; address: string[] };
  payableTo: string; hours: string[][]; accepting: string; ada: string;
}
const locationPages = (l: FormLocation): FormPage[] => {
  const top = (part: string): FormCell[] => [
    [20, 693, 'Section 4'], [107, 693, `Practice Location Information${part}`],
    ...(l.no > 1 ? [[128, 668, 'LOCATION*'], [186, 668, '#'], [197, 668, String(l.no), V]] as FormCell[] : []),
  ];
  const DAY_AT: Record<string, [number, number]> = {
    MONDAY: [119, 374], TUESDAY: [117, 350], WEDNESDAY: [107, 326], THURSDAY: [113, 302], FRIDAY: [356, 374], SATURDAY: [346, 350], SUNDAY: [353, 326],
  };
  const billing: FormCell[] = l.billing ? [
    [103, 252, l.billing.contact[0], V], [103, 224, l.billing.contact[1], V], ...formAddress(179, l.billing.address),
  ] : formAddress(179, ['', '', '', '', '']);
  return [
    { header: true, cells: [
      ...top(''), [105, 659, 'CURRENTLY'], [239, 659, 'PREVIOUS'], [105, 652, 'PRACTICING AT'], ...yesNo(652, 179, 211, l.practicing),
      [239, 652, 'OR FUTURE'], [288, 648, l.start, V], [105, 645, 'THIS ADDRESS?*'], [239, 645, 'START DATE?'],
      [20, 633, 'If you have additional', 'note'], [20, 625, 'practice locations, use', 'note'],
      [104, 625, l.name, V], [105, 612, 'PHYSICIAN GROUP / PRACTICE NAME TO APPEAR IN DIRECTORY (DO NOT ABBREVIATE)*'],
      [103, 594, l.w9, V], [105, 581, 'GROUP / CORPORATE NAME AS IT APPEARS ON W-9, IF DIFFERENT FROM ABOVE (DO NOT ABBREVIATE)'],
      ...formAddress(550, l.address),
      [105, 507, 'SEND GENERAL'], [105, 500, 'CORRESPON-'], ...yesNo(500, 179, 211, ''), [105, 494, 'DENCE HERE?*'],
      [232, 500, l.phone, V], [411, 500, l.fax, V], [233, 488, 'TELEPHONE*'], [413, 488, 'FAX'],
      [105, 470, l.email, V], [105, 456, 'OFFICE E-MAIL ADDRESS'],
      [431, 446, 'PRIMARY'], [487, 443, 'USE INDIVIDUAL'], [554, 443, 'USE GROUP'], [431, 438, 'TAX ID'], [487, 438, 'TAX ID'], [554, 438, 'TAX ID'],
      [l.taxIdUse === 'GROUP' ? 538 : 471, 438, 'X', V], [105, 438, l.individualTaxId ?? '', V], [267, 438, l.taxId, V],
      [107, 424, 'INDIVIDUAL TAX ID'], [269, 424, 'GROUP TAX ID'],
      [19, 407, 'Office Manager'], ...contactLines(386, l.manager),
      [19, 260, 'Billing Contact'], [105, 240, 'LAST NAME*'], [105, 211, 'FIRST NAME*'], [566, 211, 'M.I.'], ...billing,
      [105, 117, 'TELEPHONE*'], [286, 117, 'FAX'], [105, 86, 'E-MAIL ADDRESS'],
    ] },
    { header: true, cells: [
      ...top(' - Page 2 of 5'), [104, 635, l.payableTo, V], [104, 623, 'CHECK PAYABLE TO*'], [105, 584, 'LAST NAME*'], [105, 554, 'FIRST NAME*'],
      ...formAddress(522, ['', '', '', '', '']),
      ...Object.entries(DAY_AT).flatMap(([day, [x, y]]): FormCell[] => {
        const [, a = 'None', ap = '', b = 'None', bp = ''] = l.hours.find((h) => h[0] === day) ?? [];
        const at = x < 200 ? [167, 223, 262, 319] : [400, 457, 496, 554];
        return [[x, y, day], [at[0], y - 4, a, V], [at[1], y - 4, ap, V], [at[2], y - 4, b, V], [at[3], y - 4, bp, V]];
      }),
      [104, 281, '24/7 PHONE COVERAGE?*'], [187, 281, 'IF YES'], ...yesNo(265, 122, 153, ''), [206, 269, 'ANSWERING'], [206, 265, 'SERVICE'],
      [106, 233, 'ACCEPT NEW PATIENTS INTO THIS PRACTICE?*'], ...yesNo(233, 284, 316, l.accepting),
      [360, 233, 'ACCEPT ALL NEW PATIENTS?*'], ...yesNo(233, 539, 571, 'No'),
    ] },
    { header: true, cells: [
      ...top(' - Page 4 of 5'), [104, 601, 'DOES THIS OFFICE MEET ADA ACCESSIBILITY REQUIREMENTS?*'], ...yesNo(602, 302, 335, l.ada),
    ] },
  ];
};

const policyBlock = (y: number, p: { carrier: string; selfInsured: string; address: string[]; from: string; to: string; occ: string; agg: string; no: string }): FormCell[] => [
  [484, y + 15, 'SELF-INSURED?*'], ...yesNo(y + 15, 550, 581, p.selfInsured),
  [105, y + 11, p.carrier, V], [105, y, 'CARRIER OR SELF-INSURED NAME*'], ...formAddress(y - 32, p.address),
  [445, y - 76, 'TYPE OF'], [502, y - 79, 'INDIVIDUAL'], [557, y - 79, 'SHARED'], [445, y - 83, 'COVERAGE?*'],
  [220, y - 83, p.from, V], [336, y - 83, p.to, V],
  [107, y - 93, 'ORIGINAL EFFECTIVE DATE*'], [220, y - 93, 'EFFECTIVE DATE*'], [339, y - 93, 'EXPIRATION DATE'],
  [295, y - 113, '$', 'note'], [441, y - 113, '$', 'note'], [302, y - 117, p.occ, V], [448, y - 117, p.agg, V],
  [300, y - 127, 'AMOUNT OF COVERAGE PER OCCURRENCE'], [446, y - 127, 'AMOUNT OF COVERAGE AGGREGATE'],
  [103, y - 172, p.no, V], [105, y - 183, 'POLICY NUMBER*'],
];
const jobTop = (y: number, name: string, address: string[]): FormCell[] => [
  [107, y + 26, 'WORK HISTORY'], [105, y + 12, name, V], [107, y, 'PRACTICE / EMPLOYER NAME'], ...formAddress(y - 34, address, 107),
];
/** The three date labels do not share one baseline, as in the real form. */
const jobRest = (y: number, [phone, from, to, reason]: string[]): FormCell[] => [
  [104, y + 12, phone, V], [105, y, 'TELEPHONE'], [295, y, 'FAX'],
  [103, y - 18, 'United States', V], [177, y - 21, from, V], [300, y - 18, to, V],
  [105, y - 33, 'COUNTRY CODE'], [172, y - 33, 'START DATE'], [296, y - 30, 'END DATE'],
  [105, y - 45, 'REASON FOR DEPARTURE (IF APPLICABLE)'], [100, y - 57, reason, V],
];

const STD_LOCATIONS: FormLocation[] = [
  { no: 1, practicing: 'Yes', start: '05/01/2026', name: 'SAMPLE Smile Studio', w9: 'SAMPLE Dental Group PC', address: ['100 Sample Rd', 'Ste 200', 'Sampleburg', 'NY', '14999-1111'],
    phone: '716-555-0100', fax: '716-555-0101', email: 'office@example.test', taxId: '90-0000001', taxIdUse: 'GROUP',
    manager: ['Example', 'Pat', '716-555-0150', '716-555-0151', 'pat@example.test'],
    billing: { contact: ['Sample', 'Bill'], address: ['77 Billing Way', '', 'Billtown', 'NY', '14998'] }, payableTo: 'SAMPLE Dental Group PC',
    hours: [['MONDAY', '8:00', 'A', '6:00', 'P'], ['THURSDAY', '9:30', 'A', '1:00', 'P'], ['FRIDAY', '8:00', 'A', '12:00', 'P']], accepting: 'Yes', ada: 'No' },
  { no: 2, practicing: 'No', start: '09/01/2020', name: 'SAMPLE Lakeside Dental', w9: '', address: ['22 Example Blvd', '', 'Exampleton', 'NY', '14997'],
    phone: '716-555-0200', fax: '', email: '', taxId: '', taxIdUse: 'INDIVIDUAL', individualTaxId: '900-66-4321',
    manager: ['Second', 'Lee', '', '', ''], payableTo: '', hours: [], accepting: 'No', ada: 'Yes' },
];

export const STD_APP_SAMPLE: FormPage[] = [
  { header: false, cells: [
    [42, 779, 'CAQH PROVIDER ID :'], [185, 779, 'LAST ATTESTATION DATE :'], [188, 763, '10/15/2026', V], [22, 759, '90008888', V], [339, 756, 'Provider Application'],
    [19, 612, 'SECTION 1'], [105, 612, 'Personal Information and Professional IDs'],
    [19, 591, 'Provider Type'], [102, 591, 'DDS', V], [157, 591, 'associated 3-digit code in the space'], ...yesNo(591, 317, 352, 'No'),
    [102, 561, 'SAMPLE-Molar', V], [532, 561, 'III', V], [105, 549, 'LAST NAME*'], [532, 549, 'SUFFIX (JR, III)'],
    [102, 532, 'Casey', V], [365, 532, 'Quinn', V], [105, 519, 'FIRST NAME*'], [368, 519, 'MIDDLE NAME'],
    [105, 506, 'HAVE YOU EVER USED ANOTHER NAME?*'], ...yesNo(508, 254, 299, 'No'),
    [105, 468, 'OTHER LAST NAME'], [532, 468, 'SUFFIX (JR, III)'], [105, 439, 'OTHER FIRST NAME'], [368, 439, 'OTHER MIDDLE NAME'],
    [104, 376, 'GENDER*'], [191, 376, 'X', V], [163, 376, 'MALE'], [206, 376, 'FEMALE'], [298, 376, 'DATE OF BIRTH*'], [355, 376, '04/09/1975', V],
    [105, 343, 'Sampleville', V], [105, 331, 'CITY OF BIRTH'], [450, 331, 'STATE OF'], [501, 331, 'COUNTRY OF'], [451, 323, 'BIRTH'], [501, 323, 'BIRTH'],
    [105, 304, 'SSN*'], [125, 301, '900-66-4321', V], [301, 304, '1234567893', V], [504, 304, 'United States', V],
    [304, 291, 'FOREIGN NATIONAL IDENTIFICATION NUMBER (FNIN)'], [505, 291, 'FNIN COUNTRY OF ISSUE'],
    [20, 236, 'Home Address'], [104, 230, '1 Fake Home Ln', V], [106, 218, 'STREET'],
    [104, 200, 'Hometown', V], [449, 200, 'NY', V], [500, 200, '14996', V], [105, 188, 'CITY'], [450, 188, 'STATE'], [501, 188, 'ZIP CODE'],
    [104, 169, '716-555-0111', V], [105, 158, 'TELEPHONE'], [105, 131, 'E-MAIL'], [133, 131, 'casey@example.test', V], [105, 107, 'FAX'],
  ] },
  { header: true, cells: [
    [20, 695, 'Section 1'], [107, 695, 'Personal Information and Professional IDs'],
    [109, 671, 'FC1234563', V], [357, 671, '08/03/2018', V], [112, 658, 'FEDERAL DEA NUMBER'], [359, 658, 'DEA ISSUE DATE'],
    [109, 638, 'NY', V], [358, 638, '07/31/2031', V], [112, 625, 'DEA STATE OF REGISTRATION'], [359, 625, 'DEA EXPIRATION DATE'],
    [112, 587, 'CDS CERTIFICATE NUMBER'], [359, 587, 'CDS ISSUE DATE'], [112, 553, 'CDS STATE OF REGISTRATION'], [359, 553, 'CDS EXPIRATION DATE'],
    ...([['099001', 'NY', '07/14/2003', '11/30/2031', 'Yes', 'Active', 'DDS'], ['OH-99002', 'OH', '10/17/2003', '12/31/2009', 'No', 'Expired', 'DDS']] as const)
      .flatMap(([no, st, from, to, here, status, type], i): FormCell[] => {
        const y = 516 - i * 110;
        return [[111, y + 12, no, V], [355, y + 12, st, V], [444, y + 12, from, V], [113, y, 'STATE LICENSE NUMBER'], [356, y, 'LICENSE ISSUING STATE'], [448, y + 1, 'LICENSE ISSUE DATE'],
          [113, y - 17, 'IF THIS IS A STATE LICENSE, ARE YOU'], ...yesNo(y - 17, 258, 308, here), [113, y - 22, 'CURRENTLY PRACTICING IN THIS STATE?'],
          [445, y - 22, to, V], [447, y - 34, 'LICENSE EXPIRATION DATE'],
          [111, y - 59, status, V], [180, y - 59, 'use license status codes. Enter'], [296, y - 59, type, V], [113, y - 71, 'LICENSE STATUS CODE'], [304, y - 71, 'LICENSE TYPE']];
      }),
    [106, 307, 'ICIPATING MEDICARE'], ...yesNo(311, 189, 227, 'No'), [244, 293, 'MEDICARE NUMBER'], [423, 293, 'UPIN'],
    [106, 277, 'ICIPATING MEDICAID'], ...yesNo(278, 189, 227, 'Yes'), [241, 274, 'MCD9001', V], [506, 274, 'NY', V], [244, 260, 'MEDICAID NUMBER'], [509, 260, 'MEDICAID STATE'],
    [106, 235, '1234567893', V], [108, 224, 'NATIONAL PROVIDER IDENTIFICATION (NPI) NUMBER'], [293, 224, 'USMLE NUMBER (WITHOUT HYPHENS)'],
    [107, 151, 'ECFMG NUMBER (NON-U.S./CANADIAN GRADUATE ONLY)'], [340, 151, 'ECFMG CERTIFICATE ISSUE DATE (NON-U.S./CANADIAN GRADUATE ONLY)'],
  ] },
  { header: true, cells: [
    [20, 693, 'Section 2'], [107, 693, 'Education and Training'],
    [111, 656, 'Undergrad Example College', V], [111, 644, 'OFFICIAL NAME OF UNDERGRADUATE SCHOOL'], [256, 527, '05/1996', V], [256, 515, 'END DATE (GRADUATION DATE)'], [410, 515, 'DEGREE AWARDED'],
    [107, 458, 'GRADUATE TYPE*:'], [110, 435, 'X', V], [126, 435, 'U.S. OR CANADIAN GRADUATE'], [282, 435, 'NON-U.S./CANADIAN GRADUATE'],
    [105, 413, 'PROFESSIONAL/MEDICAL SCHOOL'], [234, 396, 'NAME OF U.S./'], [291, 392, 'Sample State University School of Dentistry', V], [234, 388, 'CANADIAN SCHOOL:'],
    [110, 367, '1 University Ave', V], [112, 354, 'ADDRESS'],
    [111, 338, 'Collegetown', V], [252, 338, 'NY', V], [325, 338, 'United States', V], [470, 338, '14995', V], [111, 329, 'CITY'], [255, 329, 'STATE'], [327, 329, 'COUNTRY'], [471, 329, 'POSTAL CODE'],
    [110, 312, '08/1996', V], [249, 312, '05/2000', V], [409, 312, 'DDS', V], [115, 299, 'START DATE*'], [254, 299, 'END DATE (GRADUATION DATE)*'], [410, 299, 'DEGREE AWARDED'],
    [110, 280, 'GRADUATE EDUCATION AT THIS'], ...yesNo(280, 221, 257, 'Yes'),
    [107, 253, 'NON - U.S. OR CANADIAN SCHOOL'], [111, 223, 'OFFICIAL NAME OF NON-U.S. PROFESSIONAL SCHOOL'],
  ] },
  { header: true, cells: [
    [20, 702, 'Section 2'], [107, 702, 'Education and Training'], [102, 649, 'SAMPLE Teaching Hospital', V], [104, 641, 'INSTITUTION/HOSPITAL NAME (USE BOTH LINES IF REQUIRED)'],
    [164, 410, 'INTERNSHIP/'], [150, 404, 'X', V], [164, 404, 'RESIDENCY'], [222, 407, 'FELLOWSHIP'], [283, 404, 'OTHER'],
    [313, 404, '09/2000', V], [428, 404, '06/2002', V], [320, 392, 'START DATE'], [430, 392, 'END DATE'],
    [164, 310, 'INTERNSHIP/'], [164, 303, 'RESIDENCY'], [208, 303, 'X', V], [222, 306, 'FELLOWSHIP'], [283, 303, 'OTHER'],
    [313, 303, '07/2002', V], [428, 303, '06/2004', V], [318, 291, 'START DATE'], [431, 291, 'END DATE'],
  ] },
  { header: true, cells: [
    [20, 695, 'Section 3'], [107, 695, 'Professional / Medical Specialty Information'],
    [136, 680, 'Dentist, General Practice', V], [104, 677, 'SPECIALTY'], [254, 677, 'INITIAL'], [495, 672, 'HMO'], ...yesNo(672, 534, 574, 'Yes'), [104, 669, 'CODE'],
    [104, 650, 'BOARD'], ...yesNo(647, 156, 188, 'No'), [259, 647, 'DATE'], [104, 644, 'CERTIFIED?'], [495, 647, 'PPO'], ...yesNo(647, 534, 574, ''),
    [104, 626, 'CERTIFYING'], [104, 620, 'BOARD'], [224, 621, 'EXPIRATION DATE'], [494, 621, 'POS'], ...yesNo(621, 535, 575, ''), [104, 613, 'CODE'], [104, 582, 'CERTIFIED'],
  ] },
  { header: true, cells: [
    [20, 695, 'Section 3'], [107, 695, 'Professional / Medical Specialty Information'], [19, 299, 'Primary'],
    [103, 291, 'Contact', V], [105, 279, 'LAST NAME'], [103, 262, 'Cred', V], [105, 248, 'FIRST NAME'], [567, 248, 'M.I.'],
    ...formAddress(217, ['9 Cred Dr', '', 'Credtown', 'IL', '62999']),
    [103, 168, '217-555-0130', V], [284, 168, '217-555-0131', V], [105, 155, 'TELEPHONE'], [286, 155, 'FAX'], [103, 138, 'cred@example.test', V], [105, 125, 'E-MAIL ADDRESS'],
  ] },
  ...locationPages(STD_LOCATIONS[0]),
  { header: true, cells: [[19, 224, 'Section 5'], [105, 224, 'Hospital Affiliations'], [105, 201, 'HOSPITAL'], ...yesNo(201, 164, 196, 'No')] },
  { header: true, cells: [
    [19, 694, 'Section 6'], [107, 694, 'Professional Liability Insurance Carrier'],
    ...policyBlock(659, { carrier: 'SAMPLE Mutual Liability', selfInsured: 'No', address: ['1 Insurance Way', '', 'Coverville', 'IA', ''], from: '03/01/2026', to: '03/01/2027', occ: '1,000,000.00', agg: '3,000,000.00', no: 'SMP-1234567' }),
    ...policyBlock(440, { carrier: 'SAMPLE Dental Insurers', selfInsured: 'Yes', address: ['2 Insurance Way', '', 'Coverville', 'IA', '50999'], from: '05/15/2026', to: '05/15/2027', occ: '1,100,000.00', agg: '3,000,000.00', no: 'SDI-0001' }),
    [19, 238, 'Section 7'], [104, 238, 'Work History and References'], ...jobTop(166, 'SAMPLE Dental Group PC', ['100 Sample Rd', '', 'Sampleburg', 'NY', '14999']),
  ] },
  { header: true, cells: [ // the first job runs over from the page before
    [19, 695, 'Section 7'], [107, 695, 'Work History and References'], ...jobRest(656, ['716-555-0100', '09/2020', 'PRESENT', '']),
    ...jobTop(513, 'SAMPLE Family Dental', ['5 Old Rd', '', 'Oldtown', 'NY', '14994']), ...jobRest(419, ['716-555-0300', '01/2010', '01/2020', 'Moved to another practice']),
  ] },
  { header: true, cells: [
    [19, 695, 'Section 7'], [107, 695, 'Work History and References'], [105, 661, '01/2020', V], [273, 661, '09/2020', V], [105, 649, 'GAP START DATE'], [273, 649, 'GAP END DATE'], [105, 625, 'Family leave', V],
    [104, 544, 'Reference', V], [105, 532, 'LAST NAME*'], [103, 514, 'Robin', V], [105, 501, 'FIRST NAME*'], [505, 501, 'PROVIDER TYPE (CODE PG 36)'],
    ...formAddress(469, ['5 Ref Rd', '', 'Reftown', 'OH', '44999']), [105, 417, '440-555-0120', V], [106, 407, 'TELEPHONE'], [296, 407, 'FAX'],
  ] },
  { header: true, cells: [
    [19, 695, 'Section 8'], [107, 695, 'Disclosure Questions'],
    ...[660, 631, 588].flatMap((y, i): FormCell[] => [[111, y, `${i + 1}.`, 'note'], ...yesNo(y, 136, 169, 'No'), [185, y + 4, 'Have you ever been a sample question?*', 'note']]),
  ] },
  ...locationPages(STD_LOCATIONS[1]),
  { header: true, cells: [
    [20, 694, 'Section 6'], [107, 694, 'Professional Liability Insurance Carrier'],
    ...policyBlock(655, { carrier: 'SAMPLE Old Carrier', selfInsured: 'Yes', address: ['3 Insurance Way', '', 'Coverville', 'IA', ''], from: '03/01/2019', to: '03/01/2020', occ: '500,000.00', agg: '1,000,000.00', no: 'OLD-1' }),
    ...policyBlock(425, { carrier: '', selfInsured: '', address: ['', '', '', '', ''], from: '', to: '', occ: '', agg: '', no: '' }),
  ] },
  { header: true, cells: [
    [28, 692, 'Section 7'], [116, 692, 'Work History'], ...jobTop(642, 'SAMPLE First Dental', ['Unknown', '', 'Firsttown', 'OH', '44998']), ...jobRest(550, ['', '10/2004', '12/2009', 'Closed']),
    ...jobTop(404, '', ['', '', '', '', '']), ...jobRest(311, ['', '', '', '']),
  ] },
  // An uploaded document appended after the form: its text must never be read as form answers.
  { header: false, cells: [[20, 695, 'Section 1'], [105, 561, 'WRONG', V], [105, 549, 'LAST NAME*'], [110, 528, 'WRONG-1', V], [113, 516, 'STATE LICENSE NUMBER']] },
];

export async function makeStdAppPdf(pages: FormPage[] = STD_APP_SAMPLE): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = {
    label: await doc.embedFont(StandardFonts.HelveticaBold), note: await doc.embedFont(StandardFonts.TimesRoman), value: await doc.embedFont(StandardFonts.Helvetica),
  };
  const size = { label: 5, note: 6, value: 10 };
  pages.forEach((p, i) => {
    const page = doc.addPage([612, 792]);
    const text = (x: number, y: number, t: string, kind: keyof typeof fonts = 'label', s = size[kind]) => {
      if (t) page.drawText(t, { x, y, size: s, font: fonts[kind], color: rgb(0, 0, 0) });
    };
    if (p.header) {
      text(20, 780, 'CAQH Provider ID : 90008888', 'value', 7);
      text(269, 780, 'SAMPLE-Molar, Casey, DDS', 'value', 7);
      text(503, 780, 'Last Attestation : 10/15/2026', 'value', 7);
    }
    if (i < pages.length - 1) text(556, 13, 'Std. App. v6.0', 'note');
    p.cells.forEach(([x, y, t, kind]) => text(x, y, t, kind));
  });
  return doc.save();
}

/** Image-only PDF: what a scanned page looks like to a text extractor. */
export async function makeScannedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.drawRectangle({ x: 54, y: 400, width: 500, height: 300, color: rgb(0.85, 0.85, 0.85) });
  return doc.save();
}

export async function makeNotCaqhPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  ['SAMPLE Invoice #1001', 'Bill To: Example Co', 'Amount Due: $250.00', 'Due Date: 01/15/2027', 'Thank you!']
    .forEach((t, i) => page.drawText(t, { x: 54, y: 740 - i * 18, size: 11, font }));
  return doc.save();
}

async function main() {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const out = new URL('../tests/fixtures/', import.meta.url);
  mkdirSync(out, { recursive: true });
  const w = async (name: string, bytes: Promise<Uint8Array>) => writeFileSync(new URL(name, out), await bytes);
  await w('caqh_sample_a.pdf', makeCaqhPdf(SAMPLE_A));
  await w('caqh_sample_b.pdf', makeCaqhPdf(SAMPLE_B));
  await w('caqh_missing_fields.pdf', makeCaqhPdf(SAMPLE_A, { omit: ['Date of Birth', 'DEA Number', 'Carrier', 'License Expiration Date'] }));
  await w('caqh_scanned.pdf', makeScannedPdf());
  await w('not_caqh.pdf', makeNotCaqhPdf());
  await w('caqh_proview_sample.pdf', makeProviewPdf());
  await w('caqh_std_app_sample.pdf', makeStdAppPdf());
  console.log('fixtures written');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
