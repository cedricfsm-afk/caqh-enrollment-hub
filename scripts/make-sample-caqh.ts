// Generates synthetic CAQH-style provider summary PDFs for tests and the
// "Download sample CAQH PDF" button. All people and numbers are fictional.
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
  console.log('fixtures written');
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
