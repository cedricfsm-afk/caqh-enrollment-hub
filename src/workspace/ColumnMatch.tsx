import { useState } from 'react';
import type { ImportSource } from '../enroll-import/read';
import { colLetter } from '../sheetform/xlsx';

/** Which sheet, and which of its rows holds the column names. */
export function SheetBar({ source, sheet, onSheet, headerRow, onHeaderRow }: {
  source: ImportSource; sheet: number; onSheet: (i: number) => void; headerRow: number; onHeaderRow: (row: number) => void;
}) {
  return (
    <div className="imp-bar">
      {source.sheets.length > 1 && (
        <label className="inline">Sheet
          <select value={sheet} onChange={(e) => onSheet(Number(e.target.value))}>
            {source.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
          </select>
        </label>
      )}
      <label className="inline">Column names are in
        <select value={headerRow} onChange={(e) => onHeaderRow(Number(e.target.value))}>
          <option value={0}>No row (no headers)</option>
          {source.sheets[sheet].rows.slice(0, 15).map((_, i) => <option key={i} value={i + 1}>Row {i + 1}</option>)}
        </select>
      </label>
    </div>
  );
}

/** One line per field in the app: pick its column, and see the first value in it. */
export function ColumnMatch<K extends string>({ fields, main, rows, headerRow, columns, onColumns }: {
  fields: ReadonlyArray<{ key: K; label: string }>; rows: string[][]; headerRow: number;
  columns: Partial<Record<K, number>>; onColumns: (c: Partial<Record<K, number>>) => void;
  /** With a long field list: the ones always shown. The others show once they have a column, or on request. */
  main?: readonly K[];
}) {
  const [all, setAll] = useState(!main);
  // A field the user just cleared stays in place.
  const [cleared, setCleared] = useState<K[]>([]);
  const shown = all ? fields : fields.filter((f) => main!.includes(f.key) || columns[f.key] !== undefined || cleared.includes(f.key));
  const width = rows.reduce((n, r) => Math.max(n, r?.length ?? 0), 0);
  const header = (i: number) => (headerRow ? (rows[headerRow - 1]?.[i] ?? '').replace(/\s+/g, ' ').trim() : '');
  const cols = Array.from({ length: width }, (_, i) => i)
    .filter((i) => header(i) || rows.slice(headerRow).some((r) => r?.[i]?.trim()));
  const used = new Set(Object.values(columns));
  const ignored = headerRow ? cols.filter((i) => !used.has(i) && header(i)).map(header) : [];
  const sample = (i: number | undefined) => (i === undefined ? '' : rows.slice(headerRow).find((r) => r?.[i]?.trim())?.[i].trim() ?? '');
  return (
    <>
      <table className="imp">
        <thead><tr><th>Field in the app</th><th>Column in your file</th><th>First value</th></tr></thead>
        <tbody>
          {shown.map((f) => (
            <tr key={f.key}>
              <th scope="row">{f.label}</th>
              <td>
                <select aria-label={f.label} value={columns[f.key] ?? ''} onChange={(e) => {
                  const next = { ...columns };
                  if (e.target.value === '') { delete next[f.key]; setCleared([...cleared, f.key]); } else next[f.key] = Number(e.target.value);
                  onColumns(next);
                }}>
                  <option value="">Not in my file</option>
                  {cols.map((i) => <option key={i} value={i}>{header(i) || `Column ${colLetter(i)}`}</option>)}
                </select>
              </td>
              <td className="hint">{sample(columns[f.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length < fields.length && <button type="button" className="quiet" style={{ justifySelf: 'start' }} onClick={() => setAll(true)}>Show {fields.length - shown.length} more fields</button>}
      {!!ignored.length && <p className="hint">Not imported: {ignored.join(', ')}.</p>}
    </>
  );
}
