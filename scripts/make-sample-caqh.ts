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
  console.log('fixtures written');
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
