const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD. */
export const isoDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = (): string => isoDate(new Date());
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + days));
}

/** The one date format shown and exported everywhere (stored dates stay ISO YYYY-MM-DD). */
export const DATE_FORMAT = 'MM-DD-YYYY';

/** YYYY-MM-DD → MM-DD-YYYY for display and output; other input is returned unchanged. */
export function fmtDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}-${m[3]}-${m[1]}` : iso;
}

/** Timestamp → local `MM-DD-YYYY h:mm:ss AM`. */
export function fmtDateTime(timestamp: string): string {
  const d = new Date(timestamp);
  return `${fmtDate(isoDate(d))} ${d.getHours() % 12 || 12}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

/**
 * Typed date → ISO YYYY-MM-DD. Takes MM-DD-YYYY (also with / or .; 1-digit month/day are fine) and ISO.
 * '' → ''. Anything else, or an impossible date such as 02-30-2026, → null.
 */
export function parseDate(input: string): string | null {
  const t = input.trim();
  if (!t) return '';
  let y: number, mo: number, d: number;
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return isoDate(dt);
}

/** Typed month → YYYY-MM. Takes MM/YYYY (also with - or .) and YYYY-MM. '' → ''. Anything else → null. */
export function parseMonth(input: string): string | null {
  const t = input.trim();
  if (!t) return '';
  const a = t.match(/^(\d{1,2})[-/.](\d{4})$/), b = t.match(/^(\d{4})-(\d{1,2})$/);
  const [y, m] = a ? [a[2], Number(a[1])] : b ? [b[1], Number(b[2])] : ['', 0];
  return y && m >= 1 && m <= 12 ? `${y}-${pad(m)}` : null;
}
/** YYYY-MM → MM/YYYY for display. */
export const fmtMonth = (s: string): string => s.replace(/^(\d{4})-(\d{2})$/, '$2/$1');
