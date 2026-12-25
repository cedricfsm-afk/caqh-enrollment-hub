import { fmtDate } from '../../core/model/dates';
import {
  PDFCheckBox, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, StandardFonts, type PDFField,
} from 'pdf-lib';
import { resolveBool, resolveText, type FillContext } from './sources';

export type PdfFieldType = 'text' | 'checkbox' | 'dropdown' | 'radio' | 'list' | 'other';
export interface PdfFieldInfo { name: string; type: PdfFieldType; options: string[] }

export type Inspection =
  | { ok: true; fields: PdfFieldInfo[] }
  | { ok: false; reason: 'flat' | 'encrypted' | 'not_pdf' };

/** IndexedDB may hand back a typed array from another realm, which pdf-lib rejects: copy it. */
const asBytes = (b: Uint8Array | ArrayBuffer): Uint8Array => new Uint8Array(b);

const typeOf = (f: PDFField): PdfFieldType =>
  f instanceof PDFTextField ? 'text' : f instanceof PDFCheckBox ? 'checkbox' : f instanceof PDFDropdown ? 'dropdown'
    : f instanceof PDFRadioGroup ? 'radio' : f instanceof PDFOptionList ? 'list' : 'other';

const optionsOf = (f: PDFField): string[] =>
  f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup ? f.getOptions() : [];

/** Reads a blank form's AcroForm fields. No fields → "flat" (not fillable). */
export async function inspectPdf(bytes: Uint8Array): Promise<Inspection> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(asBytes(bytes), { updateMetadata: false });
  } catch (e) {
    return { ok: false, reason: /encrypt/i.test(String(e)) ? 'encrypted' : 'not_pdf' };
  }
  const fields = doc.getForm().getFields()
    .map((f) => ({ name: f.getName(), type: typeOf(f), options: optionsOf(f) }))
    .filter((f) => f.type !== 'other');
  return fields.length ? { ok: true, fields } : { ok: false, reason: 'flat' };
}

/** field name → source key ('' = leave blank). */
export type Mapping = Record<string, string>;

// Helvetica (WinAnsi) can't draw every character; swap the common ones and drop the rest.
const OK = /^[\x20-\x7E\xA0-\xFF\n]$/;
const winAnsi = (s: string) =>
  [...s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')]
    .map((ch) => (OK.test(ch) ? ch : [...ch.normalize('NFD')].filter((c) => OK.test(c)).join('')))
    .join('').replace(/ {2,}/g, ' ').trim();

/** Fills one copy of the form. `flatten` bakes values into the page so they can't be edited. */
export async function fillPdf(template: Uint8Array, mapping: Mapping, ctx: FillContext, flatten: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.load(asBytes(template), { updateMetadata: false });
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [name, key] of Object.entries(mapping)) {
    if (!key) continue;
    const f = form.getFieldMaybe(name);
    if (!f) continue;
    if (f instanceof PDFCheckBox) {
      if (resolveBool(key, ctx)) f.check(); else f.uncheck();
      continue;
    }
    const v = winAnsi(resolveText(key, ctx));
    if (f instanceof PDFTextField) {
      const max = f.getMaxLength();
      f.setText(max !== undefined ? v.slice(0, max) : v);
    } else if (f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup) {
      // Radio exports are often "Yes_69" / "No_46": match the word before the suffix too.
      const lc = v.toLowerCase();
      const opts = f.getOptions();
      const opt = opts.find((o) => o.toLowerCase() === lc) ?? (lc ? opts.find((o) => o.toLowerCase().replace(/_\d+$/, '') === lc) : undefined);
      if (opt) f.select(opt);
    }
  }
  form.updateFieldAppearances(font);
  if (flatten) form.flatten();
  return doc.save();
}

const safe = (s: string) => s.trim().replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'Unknown';

/** `[LastName]_[FirstName]_[TemplateName]_[MM-DD-YYYY].pdf`; `today` is ISO. */
export const outputFileName = (last: string, first: string, template: string, today: string): string =>
  `${safe(last)}_${safe(first)}_${safe(template)}_${fmtDate(today)}.pdf`;

/** `[Who]_[Payer]_Packet_[MM-DD-YYYY].pdf` */
export const packetFileName = (who: string, payer: string, today: string): string =>
  `${[who, payer].filter(Boolean).map(safe).join('_')}_Packet_${fmtDate(today)}.pdf`;

/** `[Who]_[Letter]_[Payer]_[MM-DD-YYYY].pdf` */
export const letterFileName = (who: string, letter: string, payer: string, today: string): string =>
  `${[who, letter, payer].filter(Boolean).map(safe).join('_')}_${fmtDate(today)}.pdf`;

/** `[Facility]_[TemplateName]_[MM-DD-YYYY].pdf`, for a form with no provider. */
export const facilityFileName = (facility: string, template: string, today: string): string =>
  `${safe(facility)}_${safe(template)}_${fmtDate(today)}.pdf`;
