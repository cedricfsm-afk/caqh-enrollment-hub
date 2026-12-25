import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type DragEvent } from 'react';
import { db } from '../../core/db/db';
import { PASTED, type ImportSource as Source } from '../enrollments/read';
import {
  LOCATION_COLUMNS, LOCATION_HEADERS, LOCATION_KINDS, LOCATION_TEMPLATE, locationProblem, planLocations,
  type LocationColumns, type LocationDecision, type LocationDecisions, type LocationInput, type LocationKey, type LocationKind, type LocationRow,
} from './plan';
import { locationStamp, saveLocations } from './save';
import { fmtDate } from '../../core/model/dates';
import { startW9s, type W9Card } from '../w9/plan';
import { readW9 } from '../w9/read';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { ColumnMatch, SheetBar } from '../shared/ColumnMatch';
import { LOCATION_FIELDS } from '../../core/model/fields';
import { ImportExample, ImportGuide, ImportSteps } from '../shared/ImportGuide';
import { ImportSource } from '../shared/ImportSource';
import { plural, saveLabel } from '../shared/save-label';
import { W9Review } from '../w9/W9Review';

const PILL: Record<LocationKind, string> = { New: 'pill-ready', Update: 'pill-ready', Check: 'pill-warn', 'No change': 'pill-plain', 'Same place': 'pill-plain', Error: 'pill-blocked' };
const STEPS = ['Choose file', 'Match columns', 'Check and save', 'Done'] as const;
const W9_STEPS = ['Choose file', 'Check and save', 'Done'] as const;
const STEP_AT = { source: 0, columns: 1, preview: 2, w9: 1, done: 3 } as const;
/** Always shown in the column step. The rest shows when the file has it, or on request. */
const MAIN: LocationKey[] = ['service_location_name', 'group_name', 'group_npi', 'ein_tin', 'service_address_1', 'service_address_2', 'service_city', 'service_state', 'service_zip', 'service_phone'];
const DATES = new Set<string>(LOCATION_FIELDS.filter((f) => f.kind === 'date').map((f) => f.field));
const keep = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); };

function Decide({ r, value, onPick }: { r: LocationRow; value: LocationDecision | undefined; onPick: (d: LocationDecision | '') => void }) {
  const check = r.kind === 'Check';
  if (!check && !(r.kind === 'Update' && (r.conflicts.length || value))) return null;
  return (
    <select aria-label={`Row ${r.row} decision`} value={value ?? ''} onChange={(e) => onPick(e.target.value as LocationDecision | '')}>
      <option value="">{check ? 'Pick one' : 'Keep mine, fill blanks only'}</option>
      {check && <option value="add">Another place, add it</option>}
      {check && <option value="fill">Same place, fill blanks only</option>}
      <option value="replace">{check ? 'Same place, use the file' : 'Use the file'}</option>
      <option value="skip">Skip this row</option>
    </select>
  );
}

/** Add or complete many groups and facilities from a list or from W-9 PDFs: source, columns, preview, then one save that the Audit Log can undo. */
export function LocationImport({ onClose, onAudit, onAddOne, onOpen }: {
  onClose: () => void; onAudit: () => void; onAddOne: () => void;
  /** Opens a location after the import. */
  onOpen: (locationId: string) => void;
}) {
  const locations = useLiveQuery(() => db.locations.toArray(), []);
  const [step, setStep] = useState<keyof typeof STEP_AT>('source');
  const [source, setSource] = useState<Source | null>(null);
  const [pasted, setPasted] = useState('');
  const [sheet, setSheet] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState<LocationColumns>({});
  const [decisions, setDecisions] = useState<LocationDecisions>({});
  const [filter, setFilter] = useState<'All' | LocationKind>('All');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ ids: string[]; added: number; updated: number } | null>(null);
  const [w9, setW9] = useState<{ cards: W9Card[]; problems: string[] } | null>(null);
  useUnsaved(step !== 'done' && (!!source || !!w9 || !!pasted.trim()));

  const rows = useMemo(() => source?.sheets[sheet]?.rows ?? [], [source, sheet]);
  const input: LocationInput = useMemo(() => ({ rows, headerRow, columns, decisions, date1904: source?.date1904 ?? false }), [rows, headerRow, columns, decisions, source]);
  const plan = useMemo(() => (locations && step === 'preview' ? planLocations(input, locations) : []), [locations, step, input]);
  const close = () => { if (confirmDiscard()) onClose(); };

  const readHeader = (rs: string[][], at: number) => {
    setHeaderRow(at);
    setColumns(at ? LOCATION_HEADERS.suggest(rs[at - 1] ?? []) : {});
    setDecisions({});
  };
  const openSheet = (s: Source, i: number) => { setSheet(i); readHeader(s.sheets[i].rows, LOCATION_HEADERS.findRow(s.sheets[i].rows)); };
  const load = (s: Source) => {
    setSource(s);
    // Start on the sheet that looks most like a facility list.
    const score = s.sheets.map((x) => Object.keys(LOCATION_HEADERS.suggest(x.rows[LOCATION_HEADERS.findRow(x.rows) - 1] ?? [])).length);
    openSheet(s, score.indexOf(Math.max(...score)));
    setStep('columns');
  };
  const loadW9s = async (files: File[]): Promise<string[]> => {
    const read: Parameters<typeof startW9s>[0] = [], problems: string[] = [];
    for (const f of files) {
      const r = await readW9(await f.arrayBuffer()).catch(() => ({ ok: false as const, error: 'This file could not be read.' }));
      if (r.ok) read.push({ file: f.name, values: r.values, notes: r.notes }); else problems.push(`${f.name}: ${r.error}`);
    }
    if (!read.length) return problems;
    setW9({ cards: startW9s(read, await db.locations.toArray()), problems });
    setStep('w9');
    return [];
  };
  const saving = plan.filter((r) => r.saves);
  const added = saving.filter((r) => !r.location!.location_id).length;
  const undecided = plan.filter((r) => r.kind === 'Check' && !decisions[r.row]).length;
  const save = async () => {
    if (!locations || !source) return;
    setBusy(true);
    setError('');
    try {
      setResult(await saveLocations(input, source.name === PASTED ? 'pasted rows' : source.name, locationStamp(input, locations)));
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The locations could not be saved. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };
  const problem = locationProblem(columns);

  return (
    <Modal label="Import groups and facilities" onClose={close} className="wide imp-modal">
      {/* The workspace behind takes dropped files as CAQH PDFs. */}
      <div className="imp-body" onDragOver={keep} onDrop={keep}>
        <div className="imp-title"><h2>Import Groups and Facilities</h2>
          {step === 'source' && <button type="button" className="quiet" onClick={() => { if (confirmDiscard()) onAddOne(); }}>Only one? Type it in</button>}</div>
        <ImportSteps steps={w9 ? W9_STEPS : STEPS} current={w9 && step === 'done' ? 2 : STEP_AT[step]} />
        {step === 'source' && (
          <ImportSource
            guide={<ImportGuide
              steps={[
                { title: 'Choose your file, or paste rows', text: 'One row is one location. Start from the template if you have no list yet. Or choose W-9 PDFs, one per group.' },
                { title: 'Match the columns', text: 'The app guesses which column is which. Fix any that are wrong.' },
                { title: 'Check the list', text: 'New places are added. Places you already have get their blank boxes filled.' },
                { title: 'Press the button to save', text: 'Each location is on Facility Info, ready for forms and exports.' },
              ]}
              notes={[
                'Only a location or group name is needed. Add the address, group NPI and Tax ID if you can: they stop doubles.',
                'A group with two locations needs two rows, with the group details on both.',
                'A W-9 gives the legal name, DBA, Tax ID, tax classification and address. It must be a PDF with text, not a scan. An SSN on it is left out.',
                'What you already typed is kept, unless you pick "Use the file" for that row.',
                'Opening hours, owners and SSNs are not imported from a list. Type them on Facility Info.',
                'Wrong list? Undo all of it in Data, Audit Log.',
              ]} />}
            example={<ImportExample caption="Your file can look like this" headers={['Location Name', 'Group Legal Name', 'Group NPI', 'Tax ID', 'Address', 'City', 'State', 'ZIP']}
              rows={[['Main Street Clinic', 'Example Health LLC', '1234567893', '12-3456789', '10 Main St', 'Denver', 'CO', '80202'], ['Lakeside Clinic', 'Example Health LLC', '1234567893', '12-3456789', '55 Lake Ave', 'Boulder', 'CO', '80301']]} />}
            pasteLabel="Or paste rows from a spreadsheet, with the header row" fileLabel="Group and facility file"
            template={{ headers: LOCATION_TEMPLATE, fileName: 'facility-import-template.csv' }}
            pdfs={{ button: 'Choose W-9 PDFs', label: 'W-9 files', onLoad: loadW9s }}
            pasted={pasted} onPasted={setPasted} onLoad={load} onCancel={close} />
        )}
        {step === 'columns' && source && (
          <>
            <p className="hint">Look at &quot;First value&quot;. If it is wrong, pick another column from <b>{source.name}</b>. Then press Preview.</p>
            <SheetBar source={source} sheet={sheet} onSheet={(i) => openSheet(source, i)} headerRow={headerRow} onHeaderRow={(at) => readHeader(rows, at)} />
            <ColumnMatch fields={LOCATION_COLUMNS} main={MAIN} rows={rows} headerRow={headerRow} columns={columns} onColumns={(c) => { setColumns(c); setDecisions({}); }} />
            <div className="row-actions imp-actions">
              <span className="hint" role="status">{problem ?? ''}</span>
              <button type="button" onClick={() => { setSource(null); setStep('source'); }}>Back</button>
              <button type="button" className="primary" disabled={!!problem} onClick={() => { setFilter('All'); setStep('preview'); }}>Preview</button>
            </div>
          </>
        )}
        {step === 'preview' && locations && (
          <>
            <p className="hint">Start with &quot;Check&quot; and &quot;Error&quot;. Rows you leave there are not saved. Nothing is saved until you press the button.</p>
            <div className="imp-bar">
              <div className="seg" role="group" aria-label="Show rows">
                {(['All', ...LOCATION_KINDS] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{k} {k === 'All' ? plan.length : plan.filter((r) => r.kind === k).length}</button>
                ))}
              </div>
            </div>
            <div className="imp-scroll">
              <table className="imp">
                <thead><tr><th>Row</th><th>Facility/Group</th><th>Group NPI</th><th>Tax ID</th><th>Address</th><th>Result</th><th>Details</th></tr></thead>
                <tbody>
                  {plan.filter((r) => filter === 'All' || r.kind === filter).map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td><td>{r.name}</td><td>{r.npi}</td><td>{r.ein}</td><td>{r.address}</td>
                      <td><span className={`pill ${PILL[r.kind]}`}>{r.kind}</span></td>
                      <td>
                        {r.notes.map((n) => <div key={n}>{n}</div>)}
                        {decisions[r.row] !== 'skip' && r.conflicts.map((c) => {
                          const show = (v: string) => (DATES.has(c.field) ? fmtDate(v) : v);
                          return <div key={c.field}>{c.label}: yours is <b>{show(c.current)}</b>, the file has <b>{show(c.incoming)}</b>.</div>;
                        })}
                        <Decide r={r} value={decisions[r.row]} onPick={(d) => {
                          const next = { ...decisions };
                          if (d) next[r.row] = d; else delete next[r.row];
                          setDecisions(next);
                        }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <p role="alert" className="error">{error}</p>}
            <div className="row-actions imp-actions">
              <span className="hint">{undecided ? `${undecided} to check. Rows you do not pick are not saved.` : 'You can undo the whole import from the Audit Log.'}</span>
              <button type="button" disabled={busy} onClick={() => { setError(''); setStep('columns'); }}>Back</button>
              <button type="button" className="primary" disabled={busy || !saving.length} onClick={() => void save()}>{saveLabel(added, saving.length - added)}</button>
            </div>
          </>
        )}
        {step === 'w9' && w9 && locations && (
          <W9Review start={w9.cards} problems={w9.problems} locations={locations} onBack={() => { setW9(null); setStep('source'); }}
            onSaved={(r) => { setResult(r); setStep('done'); }} />
        )}
        {step === 'done' && result && (
          <>
            <p role="status">{[result.added ? `Added ${plural(result.added)}.` : '', result.updated ? `Updated ${plural(result.updated)}.` : ''].filter(Boolean).join(' ')}</p>
            <p className="hint">Next: open each one on Facility Info and fill what is still blank. You can undo this from the Audit Log.</p>
            <div className="row-actions imp-actions">
              <button type="button" onClick={onAudit}>Open Audit Log</button>
              <button type="button" className="primary" autoFocus onClick={() => { onClose(); onOpen(result.ids[0]); }}>Open the first one</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
