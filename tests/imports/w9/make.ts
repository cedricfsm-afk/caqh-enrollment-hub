import { PDFDocument, StandardFonts } from 'pdf-lib';
import { fixture } from '../caqh/parser/pdf-node';

/** Text by the number at the end of the IRS box name (f1_01, f1_1). The numbers are the same in the 2018 and 2024 forms. */
export interface W9Values { text: Record<number, string>; tick?: number }
export const GROUP: W9Values = {
  text: { 1: 'SAMPLE Lone Star Health PLLC', 2: 'SAMPLE Lone Star Clinic', 7: '900 Example Tower, Suite 12', 8: 'Austin, TX 78701', 9: 'SAMPLE Payer Inc, PO Box 1, Dallas TX', 10: 'ACCT-77', 14: '99', 15: '1234567' },
  tick: 1,
};

/** The real blank IRS form, filled with made-up values. `flat` bakes them into the page, like a printed PDF. */
export async function makeW9(year: 2018 | 2024, v: W9Values, flat = false): Promise<Uint8Array> {
  const doc = await PDFDocument.load(fixture(`w9_blank_${year}.pdf`));
  const form = doc.getForm();
  for (const f of form.getFields()) {
    const n = Number(f.getName().match(/f1_0*(\d+)\[0\]$/)?.[1]);
    if (v.text[n]) form.getTextField(f.getName()).setText(v.text[n]);
    if (v.tick !== undefined && f.getName().endsWith(`c1_1[${v.tick}]`)) form.getCheckBox(f.getName()).check();
  }
  form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica));
  if (flat) form.flatten();
  return doc.save();
}
