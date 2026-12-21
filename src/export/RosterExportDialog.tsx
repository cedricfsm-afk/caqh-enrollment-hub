import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useRef, useState } from 'react';
import type { EnrollmentStatus } from '../model/types';
import { loadReadinessIndex } from '../readiness/batch';
import { ReadinessPill } from '../readiness/ReadinessPill';
import { PRESET_ORDER, PRESETS, type ExportPreset } from './presets';
import {
  ALL_STATUSES, DEFAULT_STATUSES, buildRoster, joinRows, loadSnapshot, locationName, logRosterExport,
  packageRosterCsv, pairKey, providerName, rosterTsv, scopeOptions, type RosterTable,
} from './roster';

type Action = 'CSV' | 'TSV';
type PresetPick = ExportPreset | 'all';
/** Status filter entry for providers assigned to a location with no enrollment for the chosen payers. */
const NO_ENROLLMENT = 'No enrollment';

const flip = (set: Set<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
const setMany = (set: Set<string>, keys: string[], off: boolean) => {
  const n = new Set(set);
  for (const k of keys) { if (off) n.add(k); else n.delete(k); }
  return n;
};

export function RosterExportDialog({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<PresetPick>('commercial');
  const [statuses, setStatuses] = useState<EnrollmentStatus[]>(DEFAULT_STATUSES);
  const [unenrolled, setUnenrolled] = useState(true);
  const [msg, setMsg] = useState('');
  const [manualTsv, setManualTsv] = useState('');
  const manualRef = useRef<HTMLTextAreaElement>(null);
  // Unticked payers / locations / provider-at-location pairs. Stored as exclusions so new data starts included.
  const [offPayers, setOffPayers] = useState<Set<string>>(new Set());
  const [offLocs, setOffLocs] = useState<Set<string>>(new Set());
  const [offPairs, setOffPairs] = useState<Set<string>>(new Set());
  const snapshot = useLiveQuery(loadSnapshot, []);
  const readiness = useLiveQuery(loadReadinessIndex, []);
  const [gate, setGate] = useState<{ action: Action; tables: RosterTable[] } | null>(null);

  const shown = useMemo<ExportPreset[]>(() => (preset === 'all' ? PRESET_ORDER : [preset]), [preset]);
  const payerGroups = useMemo(() => shown.map((id) => ({
    id,
    payers: (snapshot?.payers ?? []).filter((p) => p.preset === id).sort((a, b) => a.sort_order - b.sort_order),
  })), [snapshot, shown]);
  const payers = useMemo(() => new Set(payerGroups.flatMap((g) => g.payers.map((p) => p.payer_id)).filter((id) => !offPayers.has(id))),
    [payerGroups, offPayers]);

  const scope = useMemo(() => (snapshot ? scopeOptions(snapshot) : []), [snapshot]);
  const pairs = useMemo(() => new Set(scope
    .filter((l) => !offLocs.has(l.location.location_id))
    .flatMap((l) => l.providers.map((p) => p.key).filter((k) => !offPairs.has(k)))), [scope, offLocs, offPairs]);
  /** Enrollment rows each provider-at-location would add with the current payers + statuses. */
  const pairRows = useMemo(() => {
    const m = new Map<string, number>();
    if (snapshot) {
      for (const id of shown) {
        for (const r of joinRows(snapshot, id, statuses, { payers })) {
          const k = pairKey(r.provider.provider_id, r.location.location_id);
          m.set(k, (m.get(k) ?? 0) + 1);
        }
      }
    }
    return m;
  }, [snapshot, shown, statuses, payers]);

  /** One table per layout. A layout with no payers ticked is left out. With "All presets", empty ones are hidden. */
  const tables = useMemo(() => {
    if (!snapshot) return null;
    const out = payerGroups
      .filter((g) => g.payers.some((p) => payers.has(p.payer_id)))
      .map((g) => buildRoster(snapshot, g.id, statuses, { pairs, payers, unenrolled }));
    return preset === 'all' ? out.filter((t) => t.rows.length > 0) : out;
  }, [snapshot, payerGroups, payers, statuses, pairs, unenrolled, preset]);

  const blockedIn = (ts: RosterTable[]) => (readiness
    ? ts.flatMap((t) => t.rows).filter((r) => readiness.byEnrollment.get(r.key)?.status === 'BLOCKED') : []);
  const blocked = gate ? blockedIn(gate.tables) : [];
  const rowCount = (ts: RosterTable[]) => ts.reduce((n, t) => n + t.rows.length, 0);

  /** Pre-Export Gate: any BLOCKED row asks Fix First vs Export Anyway (Flagged). */
  function attempt(action: Action, ts: RosterTable[]) {
    if (blockedIn(ts).length) return setGate({ action, tables: ts });
    void (action === 'CSV' ? exportCsv(ts, 0) : copyTsv(ts[0], 0));
  }

  const toggle = (s: EnrollmentStatus) =>
    setStatuses((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : ALL_STATUSES.filter((x) => x === s || cur.includes(x))));

  async function exportCsv(ts: RosterTable[], flagged: number) {
    const { name, blob } = await packageRosterCsv(ts, new Date());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    for (const t of ts) await logRosterExport(t, 'CSV', blockedIn([t]).length);
    setMsg(`Exported ${rowCount(ts)} rows${ts.length > 1 ? ` in ${ts.length} files (zip)` : ''}.${flagged ? ` ${flagged} flagged BLOCKED.` : ''}`);
  }

  async function copyTsv(t: RosterTable, flagged: number) {
    const tsv = rosterTsv(t);
    try {
      await navigator.clipboard.writeText(tsv);
      setManualTsv('');
      setMsg(`Copied ${t.rows.length} rows.${flagged ? ` ${flagged} flagged BLOCKED.` : ''} Paste into cell A1 of your sheet.`);
    } catch {
      setManualTsv(tsv);
      setMsg('Clipboard blocked. The text below is selected: press ⌘C.');
      setTimeout(() => { manualRef.current?.focus(); manualRef.current?.select(); });
    }
    await logRosterExport(t, 'TSV', flagged);
  }

  const visible = tables ?? [];
  const empty = rowCount(visible) === 0;
  const multi = visible.length > 1;
  return (
    <div className="modal xwide" role="dialog" aria-label="Roster export">
      <h2>Roster Export</h2>
      <div className="export-controls">
        <label>Preset
          <select value={preset} onChange={(e) => { setPreset(e.target.value as PresetPick); setMsg(''); }}>
            <option value="all">All presets (one file per layout)</option>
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
          <label className="inline" title="Providers assigned to a location with no enrollment for the chosen payers">
            <input type="checkbox" checked={unenrolled} onChange={() => setUnenrolled((v) => !v)} />{NO_ENROLLMENT}
          </label>
        </fieldset>
      </div>
      <fieldset className="scope-filter" aria-label="Payers">
        <legend>Payers</legend>
        {payerGroups.map(({ id, payers: list }) => {
          const ids = list.map((p) => p.payer_id);
          return (
            <fieldset key={id} className="scope-loc" aria-label={PRESETS[id].label}>
              <legend>
                {PRESETS[id].label}
                {list.length > 1 && (
                  <span className="scope-all">
                    <button type="button" className="link" onClick={() => setOffPayers((c) => setMany(c, ids, false))}>All</button>
                    <button type="button" className="link" onClick={() => setOffPayers((c) => setMany(c, ids, true))}>None</button>
                  </span>
                )}
              </legend>
              {list.length === 0 && <p className="hint">No payers use this layout.</p>}
              {list.map((p) => (
                <label key={p.payer_id} className="inline">
                  <input type="checkbox" checked={!offPayers.has(p.payer_id)}
                    onChange={() => { setOffPayers((c) => flip(c, p.payer_id)); setMsg(''); }} />
                  {p.name}
                </label>
              ))}
            </fieldset>
          );
        })}
      </fieldset>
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
                    <button type="button" className="link" onClick={() => setOffPairs((c) => setMany(c, keys, false))}>All</button>
                    <button type="button" className="link" onClick={() => setOffPairs((c) => setMany(c, keys, true))}>None</button>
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
      {empty ? (
        <div className="roster-preview">
          <p className="empty">No enrollments match these payers, statuses and location/provider picks.</p>
        </div>
      ) : visible.map((t) => (
        <section key={t.preset} aria-label={`${PRESETS[t.preset].label} roster`}>
          {multi && (
            <h3 className="roster-section">{PRESETS[t.preset].label}{' '}
              <button type="button" onClick={() => attempt('TSV', [t])}>Copy this layout (TSV)</button></h3>
          )}
          <p className="hint" data-testid="roster-summary">
            {t.rows.length} {t.rows.length === 1 ? 'row' : 'rows'} (one per provider × location × payer).{' '}
            {t.missingCount > 0
              ? <span className="missing-note">{t.missingCount} required {t.missingCount === 1 ? 'cell is' : 'cells are'} blank (yellow).</span>
              : t.rows.length > 0 && 'No required cells blank.'}
          </p>
          <div className="roster-preview">
            <table aria-label={multi ? `Roster preview: ${PRESETS[t.preset].label}` : 'Roster preview'}>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  {t.headers.map((h, i) => <th key={h} scope="col" className={t.rows.some((r) => r.cells[i].required) ? 'req' : ''}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row">{r.label}{' '}
                      {readiness?.byEnrollment.get(r.key) && <ReadinessPill status={readiness.byEnrollment.get(r.key)!.status} />}</th>
                    {r.cells.map((c, i) => (
                      <td key={t.headers[i]} className={c.missing ? 'blank-required' : undefined}
                        title={c.missing ? `${t.headers[i]} is required` : undefined}>{c.value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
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
            const g = gate;
            setGate(null);
            void (g.action === 'CSV' ? exportCsv(g.tables, blocked.length) : copyTsv(g.tables[0], blocked.length));
          }}>Export Anyway (Flagged)</button>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" disabled={empty || multi} title={multi ? 'Each layout has its own columns: use "Copy this layout" above.' : undefined}
          onClick={() => attempt('TSV', visible)}>Copy for Sheets (TSV)</button>
        <button type="button" disabled={empty} onClick={() => attempt('CSV', visible)}>{multi ? 'Export CSVs (zip)' : 'Export CSV'}</button>
      </div>
    </div>
  );
}
