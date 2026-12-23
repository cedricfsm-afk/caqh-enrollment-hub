import { SOURCES, resolveText, sourceByKey, type FillContext, type Source } from '../pdfform/sources';

/** Extra values roster spreadsheets often ask for, on top of the PDF Forms field list. */
export const SHEET_EXTRAS: Source[] = [
  { key: 'provider.middle_initial', label: 'Middle initial', group: 'Provider', kind: 'text' },
  { key: 'provider.is_pcp', label: 'Applying as PCP (from PCP or specialist)', group: 'Provider', kind: 'yesno' },
  { key: 'provider.is_specialist', label: 'Applying as specialist (from PCP or specialist)', group: 'Provider', kind: 'yesno' },
  { key: 'assignment.location_designation', label: 'Location designation (Primary / Secondary)', group: 'Assignment', kind: 'text' },
];

export const SHEET_SOURCES: Source[] = (() => {
  const all = [...SOURCES];
  for (const x of SHEET_EXTRAS) {
    // Keep each extra next to its group so the picker reads in order.
    const at = all.map((s) => s.group).lastIndexOf(x.group);
    all.splice(at + 1, 0, x);
  }
  return all;
})();

const EXTRA = new Map(SHEET_EXTRAS.map((s) => [s.key, s]));
export const sheetSourceByKey = (k: string): Source | undefined => EXTRA.get(k) ?? sourceByKey(k);

const kindOf = (s: string): 'pcp' | 'spec' | '' =>
  /\bpcp\b|primary care/i.test(s) ? 'pcp' : /special/i.test(s) ? 'spec' : '';

/** Cell text. Dates MM-DD-YYYY; yes/no as Yes/No, or Y/N when the column asks for it. */
export function sheetText(key: string, c: FillContext, yn = false): string {
  const p = c.provider;
  let v: string;
  switch (key) {
    case 'provider.middle_initial': v = (p?.middle_name ?? '').trim().charAt(0).toUpperCase(); break;
    case 'provider.is_pcp':
    case 'provider.is_specialist': {
      const k = kindOf(p?.pcp_or_specialist ?? '');
      v = !k ? '' : (k === 'pcp') === (key === 'provider.is_pcp') ? 'Yes' : 'No';
      break;
    }
    case 'assignment.location_designation':
      v = c.assignment ? (c.assignment.is_primary_location ? 'Primary' : 'Secondary') : '';
      break;
    default: v = resolveText(key, c);
  }
  if (yn && sheetSourceByKey(key)?.kind === 'yesno') return v === 'Yes' ? 'Y' : v === 'No' ? 'N' : v;
  return v;
}
