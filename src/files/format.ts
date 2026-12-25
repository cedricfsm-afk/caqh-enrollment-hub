import { fmtDate } from '../core/model/dates';
import type { YesNo } from '../core/model/types';

/** Export date format: one constant to change (design §7). */
export const exportDate = (iso: string): string => fmtDate(iso ?? '');

export const yn = (v: YesNo | undefined): string => (v === 'Yes' ? 'Y' : v === 'No' ? 'N' : '');

const money = (s: string): string => {
  const t = (s ?? '').trim();
  if (!t) return '';
  const n = Number(t.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && /^[$\d,.\s]+$/.test(t) ? `$${n.toLocaleString('en-US')}` : t;
};

/** "$1,000,000/$3,000,000" from per-claim and aggregate; one side alone if the other is blank. */
export const coverageLimits = (perClaim: string, aggregate: string): string =>
  [money(perClaim), money(aggregate)].filter(Boolean).join('/');

/**
 * Spreadsheet apps run cells that start with = + - @ as formulas. Parsed PDF text
 * is untrusted, so such cells get a leading apostrophe. Plain negative numbers stay as-is.
 */
export function neutralize(v: string): string {
  if (/^[=+@\t\r]/.test(v)) return `'${v}`;
  if (v.startsWith('-') && !/^-\d+(\.\d+)?$/.test(v)) return `'${v}`;
  return v;
}

const csvCell = (v: string): string => {
  const s = neutralize(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * RFC 4180 CSV with CRLF line ends and a header row. Excel, on Windows above all, garbles names like Muñoz unless the
 * file starts with a byte order mark. Plain files go without it, since some payer portals trip over the mark.
 */
export const toCsv = (headers: string[], rows: string[][]): string => {
  const text = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return /[^\x00-\x7f]/.test(text) ? `\uFEFF${text}` : text;
};

/** Tab-separated text for pasting into Google Sheets / Excel. Tabs and line breaks inside cells become spaces. */
export const toTsv = (headers: string[], rows: string[][]): string =>
  [headers, ...rows].map((r) => r.map((v) => neutralize(v.replace(/[\t\r\n]+/g, ' '))).join('\t')).join('\n');
