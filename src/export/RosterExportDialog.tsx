import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useRef, useState } from 'react';
import type { EnrollmentStatus } from '../model/types';
import { PRESET_ORDER, PRESETS, type ExportPreset } from './presets';
import {
  ALL_STATUSES, DEFAULT_STATUSES, buildRoster, loadSnapshot, logRosterExport, rosterCsv, rosterFileName, rosterTsv,
} from './roster';

export function RosterExportDialog({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<ExportPreset>('commercial');
  const [statuses, setStatuses] = useState<EnrollmentStatus[]>(DEFAULT_STATUSES);
  const [msg, setMsg] = useState('');
  const [manualTsv, setManualTsv] = useState('');
  const manualRef = useRef<HTMLTextAreaElement>(null);
  const snapshot = useLiveQuery(loadSnapshot, []);
  const table = useMemo(() => (snapshot ? buildRoster(snapshot, preset, statuses) : null), [snapshot, preset, statuses]);

  const toggle = (s: EnrollmentStatus) =>
    setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : ALL_STATUSES.filter((x) => x === s || cur.includes(x))));

  async function exportCsv() {
    if (!table) return;
    const blob = new Blob([rosterCsv(table)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = rosterFileName(preset, new Date());
    a.click();
    URL.revokeObjectURL(a.href);
    await logRosterExport(table, 'CSV');
    setMsg(`Exported ${table.rows.length} rows.`);
  }

  async function copyTsv() {
    if (!table) return;
    const tsv = rosterTsv(table);
    try {
      await navigator.clipboard.writeText(tsv);
      setManualTsv('');
      setMsg(`Copied ${table.rows.length} rows. Paste into cell A1 of your sheet.`);
    } catch {
      setManualTsv(tsv);
      setMsg('Clipboard blocked. The text below is selected: press ⌘C.');
      setTimeout(() => { manualRef.current?.focus(); manualRef.current?.select(); });
    }
    await logRosterExport(table, 'TSV');
  }

  const empty = !table || table.rows.length === 0;
  return (
    <div className="modal xwide" role="dialog" aria-label="Roster export">
      <h2>Roster Export</h2>
      <div className="export-controls">
        <label>Preset
          <select value={preset} onChange={(e) => { setPreset(e.target.value as ExportPreset); setMsg(''); }}>
            {PRESET_ORDER.map((id) => <option key={id} value={id}>{PRESETS[id].label}</option>)}
          </select>
        </label>
        <fieldset className="status-filter">
          <legend>Include statuses</legend>
          {ALL_STATUSES.map((s) => (
            <label key={s} className="inline">
              <input type="checkbox" checked={statuses.includes(s)} onChange={() => toggle(s)} />{s}
            </label>
          ))}
        </fieldset>
      </div>
      {table && (
        <p className="hint" data-testid="roster-summary">
          {table.rows.length} {table.rows.length === 1 ? 'row' : 'rows'} (one per provider × location × payer).{' '}
          {table.missingCount > 0
            ? <span className="missing-note">{table.missingCount} required {table.missingCount === 1 ? 'cell is' : 'cells are'} blank (yellow).</span>
            : table.rows.length > 0 && 'No required cells blank.'}
        </p>
      )}
      <div className="roster-preview">
        {empty ? (
          <p className="empty">No enrollments match this preset and status filter.</p>
        ) : (
          <table aria-label="Roster preview">
            <thead>
              <tr>
                <th scope="col">Row</th>
                {table.headers.map((h, i) => <th key={h} scope="col" className={table.rows.some((r) => r.cells[i].required) ? 'req' : ''}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row">{r.label}</th>
                  {r.cells.map((c, i) => (
                    <td key={table.headers[i]} className={c.missing ? 'blank-required' : undefined}
                      title={c.missing ? `${table.headers[i]} is required` : undefined}>{c.value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {manualTsv && (
        <label>Roster text (tab-separated)
          <textarea ref={manualRef} readOnly rows={4} value={manualTsv} />
        </label>
      )}
      {msg && <p role="status">{msg}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" disabled={empty} onClick={() => void copyTsv()}>Copy for Sheets (TSV)</button>
        <button type="button" disabled={empty} onClick={() => void exportCsv()}>Export CSV</button>
      </div>
    </div>
  );
}
