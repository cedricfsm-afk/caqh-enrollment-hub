import { isoDate, parseDate } from '../../core/model/dates';
import { parseCsv } from '../../files/csv';
import { readXlsxRows } from '../../files/xlsx';

export interface ImportSheet { name: string; rows: string[][] }
export interface ImportSource {
  /** File name, or "Pasted rows". */
  name: string;
  sheets: ImportSheet[];
  /** The workbook counts dates from 1904 (old Mac Excel). */
  date1904: boolean;
}
export type ReadResult = { ok: true; source: ImportSource } | { ok: false; error: string };

/** More rows than this in one file is almost surely the wrong file, and would freeze the page. */
export const MAX_ROWS = 5000;
export const PASTED = 'Pasted rows';

const hasText = (rows: string[][]) => rows.some((r) => r.some((c) => c.trim()));

function check(source: ImportSource): ReadResult {
  const sheets = source.sheets.filter((s) => hasText(s.rows));
  if (!sheets.length) return { ok: false, error: 'No rows found.' };
  if (sheets.every((s) => s.rows.filter((r) => r.some((c) => c.trim())).length > MAX_ROWS + 1)) {
    return { ok: false, error: `This file has more than ${MAX_ROWS.toLocaleString('en-US')} rows. Split it into smaller files.` };
  }
  return { ok: true, source: { ...source, sheets } };
}

export const readPasted = (text: string): ReadResult => check({ name: PASTED, sheets: [{ name: '', rows: parseCsv(text).rows }], date1904: false });

/** Excel on Windows and Mac often saves CSV in an older text encoding. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export async function readFile(file: File): Promise<ReadResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    return check({ name: file.name, sheets: [{ name: '', rows: parseCsv(decodeText(bytes)).rows }], date1904: false });
  }
  if (!/\.(xlsx|xlsm)$/i.test(file.name)) return { ok: false, error: 'Use an Excel (.xlsx) or CSV file. Save older .xls or Numbers files as .xlsx first.' };
  const r = await readXlsxRows(bytes);
  if (!r.ok) {
    return { ok: false, error: r.reason === 'encrypted' ? 'This workbook has a password. Remove it in Excel, then try again.' : 'This file could not be read as an Excel workbook.' };
  }
  return check({ name: file.name, sheets: r.sheets, date1904: r.date1904 });
}

/**
 * Date text from a cell → ISO. Takes M/D/YYYY, MM-DD-YYYY, YYYY-MM-DD, two-digit years (20YY),
 * an Excel day number, and any of these followed by a time. '' → ''; anything else → null.
 */
export function readDate(text: string, date1904 = false): string | null {
  const t = text.trim().replace(/[T\s]+\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([AP]M|Z)?$/i, '');
  const short = t.match(/^(\d{1,2}[-/.]\d{1,2}[-/.])(\d{2})$/);
  const iso = parseDate(short ? `${short[1]}20${short[2]}` : t);
  if (iso !== null) return iso;
  if (!/^\d{5}(\.\d+)?$/.test(t)) return null;
  const n = Math.floor(Number(t)) + (date1904 ? 1462 : 0);
  // 1970 to 2100, so a stray 5-digit number such as a ZIP code is less likely to pass as a date.
  if (n < 25569 || n > 73050) return null;
  return isoDate(new Date(1899, 11, 30 + n));
}
