import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useRef, useState } from 'react';
import type { EnrollmentStatus } from '../model/types';
import { loadReadinessIndex } from '../readiness/batch';
import { ReadinessPill } from '../readiness/ReadinessPill';
import { PRESET_ORDER, PRESETS, type ExportPreset } from './presets';
import {
  ALL_STATUSES, DEFAULT_STATUSES, buildRoster, joinRows, loadSnapshot, locationName, logRosterExport, pairKey,
  providerName, rosterCsv, rosterFileName, rosterTsv, scopeOptions,
} from './roster';

type Action = 'CSV' | 'TSV';

export function RosterExportDialog({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<ExportPreset>('commercial');
  const [statuses, setStatuses] = useState<EnrollmentStatus[]>(DEFAULT_STATUSES);
  const [msg, setMsg] = useState('');
  const [manualTsv, setManualTsv] = useState('');
  const manualRef = useRef<HTMLTextAreaElement>(null);
  // Unticked locations / provider-at-location pairs. Stored as exclusions so new data starts included.
  const [offLocs, setOffLocs] = useState<Set<string>>(new Set());
  const [offPairs, setOffPairs] = useState<Set<string>>(new Set());
  const snapshot = useLiveQuery(loadSnapshot, []);
  const scope = useMemo(() => (snapshot ? scopeOptions(snapshot) : []), [snapshot]);
  const pairs = useMemo(() => new Set(scope
    .filter((l) => !offLocs.has(l.location.location_id))
    .flatMap((l) => l.providers.map((p) => p.key).filter((k) => !offPairs.has(k)))), [scope, offLocs, offPairs]);
  /** Rows each provider-at-location would add with the current preset + statuses. */
  const pairRows = useMemo(() => {
    const m = new Map<string, number>();
    if (snapshot) {
      for (const r of joinRows(snapshot, preset, statuses)) {
        const k = pairKey(r.provider.provider_id, r.location.location_id);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }
    return m;
  }, [snapshot, preset, statuses]);
  const table = useMemo(
    () => (snapshot ? buildRoster(snapshot, preset, statuses, pairs) : null), [snapshot, preset, statuses, pairs]);
  const flip = (set: Set<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const setAllProviders = (keys: string[], on: boolean) => setOffPairs((cur) => {
    const n = new Set(cur);
    for (const k of keys) { if (on) n.delete(k); else n.add(k); }
    return n;
  });
  const readiness = useLiveQuery(loadReadinessIndex, []);
  const [gate, setGate] = useState<Action | null>(null);
  // Row keys use the same provider|location|payer format as the readiness index.
  const blocked = table && readiness ? table.rows.filter((r) => readiness.byEnrollment.get(r.key)?.status === 'BLOCKED') : [];

  /** Pre-Export Gate: any BLOCKED row asks Fix First vs Export Anyway (Flagged). */
  function attempt(a: Action) {
    if (blocked.length) return setGate(a);
    void (a === 'CSV' ? exportCsv(0) : copyTsv(0));
  }

  const toggle = (s: EnrollmentStatus) =>
    setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : ALL_STATUSES.filter((x) => x === s || cur.includes(x))));

  async function exportCsv(flagged: number) {
    if (!table) return;
    const blob = new Blob([rosterCsv(table)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = rosterFileName(preset, new Date());
    a.click();
    URL.revokeObjectURL(a.href);
    await logRosterExport(table, 'CSV', flagged);
    setMsg(`Exported ${table.rows.length} rows.${flagged ? ` ${flagged} flagged BLOCKED.` : ''}`);
  }

  async function copyTsv(flagged: number) {
    if (!table) return;
    const tsv = rosterTsv(table);
    try {
      await navigator.clipboard.writeText(tsv);
      setManualTsv('');
      setMsg(`Copied ${table.rows.length} rows.${flagged ? ` ${flagged} flagged BLOCKED.` : ''} Paste into cell A1 of your sheet.`);
    } catch {
      setManualTsv(tsv);
      setMsg('Clipboard blocked. The text below is selected: press ⌘C.');
      setTimeout(() => { manualRef.current?.focus(); manualRef.current?.select(); });
    }
    await logRosterExport(table, 'TSV', flagged);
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
      <fieldset className="scope-filter" aria-label="Locations and providers">
        <legend>Locations and providers</legend>
        {scope.length === 0 && <p className="hint">No locations yet. Add one in the workspace first.</p>}
        {scope.map(({ location, providers }) => {
          const locOn = !offLocs.has(location.location_id);
          const name = locationName(location);
          const keys = providers.map((p) => p.key);
          return (
            <fieldset key={location.location_id} className="scope-loc" aria-label={name}>
              <legend>
                <label className="inline">
                  <input type="checkbox" checked={locOn}
                    onChange={() => { setOffLocs((cur) => flip(cur, location.location_id)); setMsg(''); }} />
                  {name}
                </label>
                {locOn && providers.length > 1 && (
                  <span className="scope-all">
                    <button type="button" className="link" onClick={() => setAllProviders(keys, true)}>All</button>
                    <button type="button" className="link" onClick={() => setAllProviders(keys, false)}>None</button>
                  </span>
                )}
              </legend>
              {locOn && providers.length === 0 && <p className="hint">No providers assigned here.</p>}
              {locOn && providers.map(({ provider, key }) => {
                const n = pairRows.get(key) ?? 0;
                return (
                  <label key={key} className="inline">
                    <input type="checkbox" checked={!offPairs.has(key)}
                      onChange={() => { setOffPairs((cur) => flip(cur, key)); setMsg(''); }} />
                    {providerName(provider)}
                    <span className="hint"> ({n === 0 ? 'no matching enrollments' : `${n} ${n === 1 ? 'row' : 'rows'}`})</span>
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      </fieldset>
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
          <p className="empty">No enrollments match this preset, status filter and location/provider picks.</p>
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
                  <th scope="row">{r.label}{' '}
                    {readiness?.byEnrollment.get(r.key) && <ReadinessPill status={readiness.byEnrollment.get(r.key)!.status} />}</th>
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
      {gate && (
        <div role="alertdialog" aria-label="Pre-export gate" className="confirm gate">
          <p><strong>{blocked.length} {blocked.length === 1 ? 'row is' : 'rows are'} BLOCKED.</strong> Payers will likely reject these:</p>
          <ul>
            {blocked.map((r) => (
              <li key={r.key}>{r.label}: {readiness?.byEnrollment.get(r.key)?.findings.find((f) => f.severity === 'BLOCKER')?.message}</li>
            ))}
          </ul>
          <button type="button" onClick={() => { setGate(null); onClose(); }}>Fix First</button>
          <button type="button" onClick={() => {
            const a = gate;
            setGate(null);
            void (a === 'CSV' ? exportCsv(blocked.length) : copyTsv(blocked.length));
          }}>Export Anyway (Flagged)</button>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" disabled={empty} onClick={() => attempt('TSV')}>Copy for Sheets (TSV)</button>
        <button type="button" disabled={empty} onClick={() => attempt('CSV')}>Export CSV</button>
      </div>
    </div>
  );
}
