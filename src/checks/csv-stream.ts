/** Cells of one CSV record with no line break outside quotes. */
export function splitLine(line: string): string[] {
  if (!line.includes('"')) return line.split(',');
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (line[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cell); cell = ''; } else cell += ch;
  }
  out.push(cell);
  return out;
}
const oddQuotes = (s: string) => { let n = 0; for (let i = s.indexOf('"'); i >= 0; i = s.indexOf('"', i + 1)) n++; return n % 2 === 1; };

/**
 * Reads a CSV of any size piece by piece, so a government list of several hundred MB never sits in memory.
 * `onRow` gets every record, the header first. Nothing leaves the browser.
 */
export async function readCsvRows(file: Blob, onRow: (cells: string[], n: number) => void, onProgress?: (done: number) => void): Promise<number> {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let open = ''; // a record whose quoted cell runs over a line break
  let n = 0;
  let bytes = 0;
  const take = (raw: string) => {
    let line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (open) { line = `${open}\n${line}`; open = ''; }
    if (line.includes('"') && oddQuotes(line)) { open = line; return; }
    if (n === 0 && line.charCodeAt(0) === 0xfeff) line = line.slice(1);
    if (line.trim()) onRow(splitLine(line), n++);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      bytes += value.byteLength;
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
      rest = lines.pop()!;
      lines.forEach(take);
      onProgress?.(file.size ? bytes / file.size : 1);
    }
    if (done) break;
  }
  rest += decoder.decode();
  if (rest) take(rest);
  if (open) onRow(splitLine(open), n++);
  return n;
}

export const headerKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** First column whose name is one of `names`, or -1. */
export function columnOf(headers: string[], ...names: string[]): number {
  const keys = headers.map(headerKey);
  for (const n of names) { const i = keys.indexOf(headerKey(n)); if (i >= 0) return i; }
  return -1;
}
