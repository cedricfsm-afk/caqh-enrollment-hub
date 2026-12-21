import { neutralize } from '../export/format';

export interface CsvDoc {
  rows: string[][];
  /** Line end the file used, kept on output. */
  eol: '\r\n' | '\n';
  bom: boolean;
  delimiter: ',' | ';' | '\t';
}

/** RFC 4180 parser (quoted cells, "" escapes, line breaks inside quotes). */
export function parseCsv(text: string): CsvDoc {
  const bom = text.charCodeAt(0) === 0xfeff;
  const s = bom ? text.slice(1) : text;
  const eol = /\r\n/.test(s) ? '\r\n' : '\n';
  const first = s.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const delimiter = (['\t', ';', ','] as const).reduce((best, d) => (count(d) > count(best) ? d : best), ',' as CsvDoc['delimiter']);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { rows, eol, bom, delimiter };
}

const cellOut = (v: string, d: string): string => {
  const s = neutralize(v);
  return s.includes(d) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Writes text into the CSV grid (row/col are 0-based) and serializes it again.
 * Cells the template already has are kept; values that look like formulas are neutralized.
 */
export function fillCsv(doc: CsvDoc, writes: Map<number, Map<number, string>>): string {
  const rows = doc.rows.map((r) => [...r]);
  const width = Math.max(0, ...rows.map((r) => r.length));
  for (const [r, cols] of writes) {
    while (rows.length <= r) rows.push([]);
    for (const [c, v] of cols) {
      if (!v) continue;
      while (rows[r].length <= c) rows[r].push('');
      rows[r][c] = v;
    }
  }
  const body = rows.map((r) => {
    const cells = [...r];
    while (cells.length < width) cells.push('');
    return cells.map((v) => cellOut(v, doc.delimiter)).join(doc.delimiter);
  }).join(doc.eol);
  return `${doc.bom ? '\uFEFF' : ''}${body}${doc.eol}`;
}
