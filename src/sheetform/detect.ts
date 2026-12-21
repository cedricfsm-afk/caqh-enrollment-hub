/** Header and data-start guesses for a template's first rows ([row][col], 0-based). */

const filled = (r: string[] | undefined) => (r ?? []).filter((v) => v.trim() !== '').length;

/** 1-based row with the most non-blank cells in the first 15 rows (earliest wins ties). */
export function detectHeaderRow(head: string[][]): number {
  let best = 0;
  let row = 1;
  for (let i = 0; i < Math.min(head.length, 15); i++) {
    const n = filled(head[i]);
    if (n > best) { best = n; row = i + 1; }
  }
  return row;
}

/** 1-based: the first fully blank row under the header (formula-only rows count as blank). */
export function detectFirstDataRow(head: string[][], headerRow: number): number {
  for (let i = headerRow; i < head.length; i++) if (!filled(head[i])) return i + 1;
  return Math.max(headerRow + 1, head.length + 1);
}

export interface Column { letter: string; index: number; header: string }

/** Header cells as one-line text, blank headers skipped. */
export function columnsOf(head: string[][], headerRow: number, letter: (i: number) => string): Column[] {
  return (head[headerRow - 1] ?? []).flatMap((h, i) => {
    const header = h.replace(/\s+/g, ' ').trim();
    return header ? [{ letter: letter(i), index: i, header }] : [];
  });
}

/** True when the header asks for Y / N (or Yes / No). */
export const wantsYN = (header: string): boolean => /\(\s*y\s*(\/|or)\s*n\s*\)|\by\s*\/\s*n\b/i.test(header);
