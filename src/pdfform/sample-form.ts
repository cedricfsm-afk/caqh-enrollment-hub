import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/** Field names on the built-in test form, chosen to exercise Auto-Suggest. */
export const SAMPLE_FORM_FIELDS = {
  text: [
    'Provider Last Name', 'Provider First Name', 'Middle Initial', 'Degree', 'Date of Birth', 'SSN',
    'Individual NPI', 'CAQH ID', 'State License Number', 'License Expiration Date', 'DEA Number',
    'Group Name', 'Group NPI', 'Tax ID (TIN)', 'Practice Address', 'City', 'State', 'ZIP',
    'Phone', 'Office Hours', 'Signature Date',
  ],
  checkbox: ['Accepting New Patients'],
  dropdown: { Gender: ['Female', 'Male', 'Other'] },
} as const;

export const SAMPLE_FORM_FILE = 'SAMPLE_Test_Enrollment_Form.pdf';

/** A synthetic fillable AcroForm for safe local testing (no real payer's form). */
export async function makeSampleForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('SAMPLE Test Enrollment Form');
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  page.drawText('SAMPLE Test Enrollment Form (synthetic, for testing only)', { x: 40, y: 750, size: 14, font: bold });
  let y = 715;
  const row = (label: string) => {
    page.drawText(label, { x: 40, y: y + 5, size: 10, font, color: rgb(0.2, 0.2, 0.2) });
    const r = { x: 220, y, width: 340, height: 18 };
    y -= 28;
    return r;
  };
  for (const name of SAMPLE_FORM_FIELDS.text) form.createTextField(name).addToPage(page, { ...row(name), font });
  for (const [name, opts] of Object.entries(SAMPLE_FORM_FIELDS.dropdown)) {
    const dd = form.createDropdown(name);
    dd.addOptions([...opts]);
    dd.addToPage(page, { ...row(name), font });
  }
  for (const name of SAMPLE_FORM_FIELDS.checkbox) {
    const r = row(name);
    form.createCheckBox(name).addToPage(page, { x: r.x, y: r.y, width: 16, height: 16 });
  }
  return doc.save();
}
