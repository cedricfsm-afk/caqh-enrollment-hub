import { loadSnapshot } from '../../core/db/snapshot';
import { locationName, providerName } from '../../core/model/names';
import { copyKeys } from '../../ui/device';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EnrollmentStatus, Payer, PayerPreset } from '../../core/model/types';
import { loadReadinessIndex } from '../../credentialing/readiness/batch';
import { ReadinessPill } from '../../credentialing/readiness/ReadinessPill';
import { LayoutEditor } from './LayoutEditor';
import { TEMPLATE_LABELS, payerDef } from './presets';
import { ALL_STATUSES, DEFAULT_STATUSES, buildPayerRoster, leftOutTerminations, logRosterExport, packageRosterCsv, rosterTsv, scopeOptions, withoutTerminated, type RosterTable } from './roster';
import { Modal } from '../../ui/Modal';
import { PickMenu, pickSummary } from '../../ui/PickMenu';
import { confirmDiscard } from '../../ui/unsaved';
import { DefaultsUsed } from '../shared/DefaultsUsed';

type Action = 'CSV' | 'TSV';
const QUICK: PayerPreset[] = ['commercial', 'medicaid', 'tx_medicaid', 'medicare'];
const payerLabel = (p: Payer) => (p.state ? `${p.name} (${p.state})` : p.name);
/** Status filter entry for providers assigned to a location with no enrollment for the chosen payers. */
const NO_ENROLLMENT = 'No enrollment';

/** Roster columns that print a defaulted field. */
const DEFAULT_COLUMNS: Record<string, string> = {
  Languages_Spoken: 'provider.languages', Provider_Ethnicity: 'provider.ethnicity', Handicap_Accessible_YN: 'location.handicap_accessible',
};

const flip = (set: Set<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
const setMany = (set: Set<string>, keys: string[], off: boolean) => {
  const n = new Set(set);
  for (const k of keys) { if (off) n.add(k); else n.delete(k); }
  return n;
};

/** Rows drawn per payer before "Show all". Copy and export always take every row. */
const PREVIEW_ROWS = 50;

/** Live data while `active`. Otherwise it keeps what it had, so a panel out of sight does no work. */
function useLiveWhile<T>(active: boolean, load: () => Promise<T>): T | undefined {
  const held = useRef<T | undefined>(undefined);
  return useLiveQuery(async () => (active ? (held.current = await load()) : held.current), [active]);
}

/**
 * Roster Export panel. `onFix` takes the user to their provider data; a new `closeSignal` closes the layout editor.
 * `active` is false while another screen covers it: the picks stay, the preview is not drawn.
 */
export function RosterExport({ onFix, closeSignal = 0, active = true }: { onFix: () => void; closeSignal?: number; active?: boolean }) {
  const [allRows, setAllRows] = useState<Set<string>>(new Set());
  const [statuses, setStatuses] = useState<EnrollmentStatus[]>(DEFAULT_STATUSES);
  const [unenrolled, setUnenrolled] = useState(true);
  const [msg, setMsg] = useState('');
  const [manualTsv, setManualTsv] = useState('');
  const manualRef = useRef<HTMLTextAreaElement>(null);
  // Ticked payers. null until the user changes it: then payers with any enrollment start ticked.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [editing, setEditing] = useState<Payer | null>(null);
  // Unticked locations / provider-at-location pairs. Stored as exclusions so new data starts included.
  const [offLocs, setOffLocs] = useState<Set<string>>(new Set());
  const [offPairs, setOffPairs] = useState<Set<string>>(new Set());
  const [showTerminated, setShowTerminated] = useState(false);
  const [withTerminations, setWithTerminations] = useState(false);
  useEffect(() => setEditing(null), [closeSignal]);
  const fullSnapshot = useLiveWhile(active, loadSnapshot);
  const snapshot = useMemo(() => (fullSnapshot && !showTerminated ? withoutTerminated(fullSnapshot, withTerminations) : fullSnapshot), [fullSnapshot, showTerminated, withTerminations]);
  const readiness = useLiveWhile(active, loadReadinessIndex);
  const [gate, setGate] = useState<{ action: Action; tables: RosterTable[] } | null>(null);

  const allPayers = useMemo(() => [...(snapshot?.payers ?? [])].sort((a, b) => a.sort_order - b.sort_order), [snapshot]);
  const chosen = useMemo(() => picked
    ?? new Set((snapshot?.enrollments ?? []).map((e) => e.payer_id)), [picked, snapshot]);
  const choose = (ids: string[], on: boolean) => {
    setPicked(setMany(new Set(chosen), ids, on)); // setMany adds the keys when its flag is true
    setMsg('');
  };
  /** Termination requests the current payer and status picks would show if their provider or facility were not terminated. */
  const terminations = useMemo(() => (fullSnapshot && !showTerminated
    ? leftOutTerminations(fullSnapshot).filter((e) => statuses.includes(e.status) && (!picked || picked.has(e.payer_id))).length
    : 0), [fullSnapshot, showTerminated, statuses, picked]);
  const chosenPayers = useMemo(() => allPayers.filter((p) => chosen.has(p.payer_id)), [allPayers, chosen]);

  const scope = useMemo(() => (snapshot ? scopeOptions(snapshot) : []), [snapshot]);
  const pairs = useMemo(() => new Set(scope
    .filter((l) => !offLocs.has(l.location.location_id))
    .flatMap((l) => l.providers.map((p) => p.key).filter((k) => !offPairs.has(k)))), [scope, offLocs, offPairs]);
  const allPairs = scope.flatMap((l) => l.providers.map((p) => p.key));
  const onLocs = scope.filter((l) => !offLocs.has(l.location.location_id)).length;
  /** Enrollment rows each provider-at-location would add with the current payers + statuses. */
  const pairRows = useMemo(() => {
    const m = new Map<string, number>();
    if (snapshot) {
      for (const p of chosenPayers) {
        for (const r of buildPayerRoster(snapshot, p, statuses)?.rows ?? []) {
          const k = r.key.split('|').slice(0, 2).join('|');
          m.set(k, (m.get(k) ?? 0) + 1);
        }
      }
    }
    return m;
  }, [snapshot, chosenPayers, statuses]);

  /** One table per ticked payer, in its own layout. Payers with no rows are listed, not shown. */
  const built = useMemo(() => (snapshot
    ? chosenPayers.map((p) => ({ payer: p, table: buildPayerRoster(snapshot, p, statuses, { pairs, unenrolled }) }))
    : []), [snapshot, chosenPayers, statuses, pairs, unenrolled]);
  const tables = built.flatMap((b) => (b.table && b.table.rows.length ? [b.table] : []));
  const emptyPayers = built.filter((b) => !b.table || !b.table.rows.length).map((b) => payerLabel(b.payer));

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
      setMsg(`Clipboard blocked. The text below is selected: press ${copyKeys()}.`);
      setTimeout(() => { manualRef.current?.focus(); manualRef.current?.select(); });
    }
    await logRosterExport(t, 'TSV', flagged);
  }

  const visible = tables;
  const defaultKeys = [...new Set(visible.flatMap((t) => t.headers.flatMap((h) => (DEFAULT_COLUMNS[h] ? [DEFAULT_COLUMNS[h]] : []))))];
  const defaultRows = [...new Set(visible.flatMap((t) => t.rows.map((r) => r.key.split('|').slice(0, 2).join('|'))))].flatMap((k) => {
    const [pid, lid] = k.split('|');
    const provider = snapshot?.providers.find((p) => p.provider_id === pid);
    return provider ? [{ provider, location: snapshot?.locations.find((l) => l.location_id === lid) ?? null }] : [];
  });
  const empty = rowCount(visible) === 0;
  const multi = visible.length > 1;
  return (
    <section className="roster-panel" aria-label="Roster export">
      <h2 className="sr-only">Roster Export</h2>
      {editing && (
        <Modal label="Edit export layout" onClose={() => { if (confirmDiscard()) setEditing(null); }} className="wide">
          <LayoutEditor payer={allPayers.find((p) => p.payer_id === editing.payer_id) ?? editing} onClose={() => setEditing(null)} />
        </Modal>
      )}
      <div className="pick-bar">
        <PickMenu label="Statuses" summary={pickSummary([...statuses, ...(unenrolled ? [NO_ENROLLMENT] : []), ...(showTerminated ? ['Terminated'] : [])], ALL_STATUSES.length + 2)}>
          {() => (
            <>
              {ALL_STATUSES.map((s) => (
                <label key={s} className="inline">
                  <input type="checkbox" checked={statuses.includes(s)} onChange={() => toggle(s)} />{s}
                </label>
              ))}
              <label className="inline" title="Providers assigned to a location with no enrollment for the chosen payers">
                <input type="checkbox" checked={unenrolled} onChange={() => setUnenrolled((v) => !v)} />{NO_ENROLLMENT}
              </label>
              <label className="inline" title="Terminated providers and facilities are left out of rosters unless this is ticked">
                <input type="checkbox" checked={showTerminated} onChange={() => setShowTerminated((v) => !v)} />Include terminated providers and facilities
              </label>
            </>
          )}
        </PickMenu>
        <PickMenu label="Payers" summary={pickSummary(chosenPayers.map((p) => p.name), allPayers.length)} search="Find a payer"
          tools={(
            <>
              <button type="button" className="link" onClick={() => choose(allPayers.map((p) => p.payer_id), true)}>All payers</button>
              <button type="button" className="link" onClick={() => choose(allPayers.map((p) => p.payer_id), false)}>Clear payers</button>
              {QUICK.filter((q) => allPayers.some((p) => p.preset === q)).map((q) => (
                <button key={q} type="button" className="link"
                  onClick={() => choose(allPayers.filter((p) => p.preset === q).map((p) => p.payer_id), true)}>+ {TEMPLATE_LABELS[q].replace(/ \(.*\)$/, '')}</button>
              ))}
            </>
          )}>
          {(needle) => {
            const list = allPayers.filter((p) => payerLabel(p).toLowerCase().includes(needle));
            return list.length ? list.map((p) => (
              <span key={p.payer_id} className="payer-pick">
                <label className="inline">
                  <input type="checkbox" checked={chosen.has(p.payer_id)} onChange={() => choose([p.payer_id], !chosen.has(p.payer_id))} />
                  {payerLabel(p)}
                </label>
                {!payerDef(p) && <span className="hint"> (no columns yet)</span>}
                <button type="button" className="link" aria-label={`Edit layout: ${p.name}`} onClick={() => setEditing(p)}>Edit layout</button>
              </span>
            )) : <p className="hint">No payer matches.</p>;
          }}
        </PickMenu>
        <PickMenu label="Locations and providers" className="wide" search="Find a provider or location"
          summary={!scope.length ? 'None yet' : `${pairs.size} of ${allPairs.length} provider${allPairs.length === 1 ? '' : 's'}, ${onLocs} of ${scope.length} location${scope.length === 1 ? '' : 's'}`}
          tools={scope.length > 0 && (
            <>
              <button type="button" className="link" onClick={() => { setOffLocs(new Set()); setOffPairs(new Set()); setMsg(''); }}>Everyone</button>
              <button type="button" className="link" onClick={() => { setOffLocs(new Set()); setOffPairs(new Set(allPairs)); setMsg(''); }}>Clear providers</button>
            </>
          )}>
          {(needle) => {
            if (!scope.length) return <p className="hint">No locations yet. Add one in Facility Info first.</p>;
            const found = scope.flatMap(({ location, providers }) => {
              const name = locationName(location);
              const list = name.toLowerCase().includes(needle) ? providers : providers.filter((p) => providerName(p.provider).toLowerCase().includes(needle));
              return list.length || name.toLowerCase().includes(needle) ? [{ location, name, providers, list }] : [];
            });
            if (!found.length) return <p className="hint">No provider or location matches.</p>;
            return found.map(({ location, name, providers, list }) => {
              const locOn = !offLocs.has(location.location_id);
              const keys = providers.map((p) => p.key);
              return (
                <fieldset key={location.location_id} className="scope-loc" aria-label={name}>
                  <legend>
                    <label className="inline">
                      <input type="checkbox" checked={locOn}
                        onChange={() => { setOffLocs((cur) => flip(cur, location.location_id)); setMsg(''); }} />
                      {name}
                    </label>
                    {locOn && providers.length > 1 && !needle && (
                      <span className="scope-all">
                        <button type="button" className="link" aria-label={`All providers at ${name}`} onClick={() => setOffPairs((c) => setMany(c, keys, false))}>All</button>
                        <button type="button" className="link" aria-label={`No providers at ${name}`} onClick={() => setOffPairs((c) => setMany(c, keys, true))}>None</button>
                      </span>
                    )}
                  </legend>
                  {locOn && providers.length === 0 && <p className="hint">No providers assigned here.</p>}
                  {locOn && list.map(({ provider, key }) => {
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
            });
          }}
        </PickMenu>
      </div>
      {terminations > 0 && (
        <p role="note" className="pdf-warn">
          {withTerminations
            ? `Including ${terminations} termination request${terminations === 1 ? '' : 's'} for terminated providers or facilities. `
            : `${terminations} termination request${terminations === 1 ? ' is' : 's are'} left out because the provider or facility is terminated. `}
          <button type="button" onClick={() => { setWithTerminations((v) => !v); setMsg(''); }}>{withTerminations ? 'Leave out' : 'Include'}</button>
        </p>
      )}
      {!empty && visible.some((t) => !t.payer?.layout) && (
        <p className="hint" role="note">Columns, action codes and required cells are ProviderKeep’s suggestion unless you edited the layout. Check with the payer before you send a roster.</p>
      )}
      {empty ? (
        <div className="roster-preview">
          <p className="empty">{chosen.size === 0
            ? 'Tick one or more payers above.'
            : 'No enrollments match these payers, statuses and location/provider picks.'}</p>
        </div>
      ) : active && visible.map((t) => (
        <section className="roster-block" key={t.payer?.payer_id ?? t.preset} aria-label={`${t.title} roster`}>
          {multi && (
            <h3 className="roster-section">{t.title}{' '}
              <button type="button" onClick={() => attempt('TSV', [t])}>Copy this payer (TSV)</button></h3>
          )}
          <p className="hint" data-testid="roster-summary">
            {t.rows.length} {t.rows.length === 1 ? 'row' : 'rows'} (one per provider × location × payer).{' '}
            {t.missingCount > 0
              ? <span className="missing-note">{t.missingCount} required {t.missingCount === 1 ? 'cell is' : 'cells are'} blank (yellow).</span>
              : t.rows.length > 0 && 'No required cells blank.'}
          </p>
          <div className="roster-preview" tabIndex={0} role="region" aria-label={`${t.title} preview (scroll)`}>
            <table aria-label={multi ? `Roster preview: ${t.title}` : 'Roster preview'}>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  {t.headers.map((h, i) => <th key={h} scope="col" className={t.rows.some((r) => r.cells[i].required) ? 'req' : ''}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {(allRows.has(t.payer?.payer_id ?? t.preset) ? t.rows : t.rows.slice(0, PREVIEW_ROWS)).map((r) => (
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
          {t.rows.length > PREVIEW_ROWS && !allRows.has(t.payer?.payer_id ?? t.preset) && (
            <p className="hint roster-more">Showing the first {PREVIEW_ROWS} of {t.rows.length} rows. Copy and export take them all.
              <button type="button" aria-label={`Show all ${t.rows.length} rows of ${t.title}`} onClick={() => setAllRows((c) => new Set(c).add(t.payer?.payer_id ?? t.preset))}>Show all</button></p>
          )}
        </section>
      ))}
      {!empty && emptyPayers.length > 0 && <p className="hint">No rows for: {emptyPayers.join(', ')}.</p>}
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
          <button type="button" onClick={() => { setGate(null); onFix(); }}>Fix First</button>
          <button type="button" onClick={() => {
            const g = gate;
            setGate(null);
            void (g.action === 'CSV' ? exportCsv(g.tables, blocked.length) : copyTsv(g.tables[0], blocked.length));
          }}>Export Anyway (Flagged)</button>
        </div>
      )}
      {!empty && <DefaultsUsed keys={defaultKeys} rows={defaultRows} />}
      {msg && <p role="status">{msg}</p>}
      <div className="row-actions">
        <button type="button" disabled={empty || multi} title={multi ? 'Each payer has its own columns: use "Copy this payer" above.' : undefined}
          onClick={() => attempt('TSV', visible)}>Copy for Sheets (TSV)</button>
        <button type="button" className="primary" disabled={empty} onClick={() => attempt('CSV', visible)}>{multi ? `Export ${visible.length} CSVs (zip)` : 'Export CSV'}</button>
      </div>
    </section>
  );
}
