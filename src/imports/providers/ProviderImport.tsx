import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type DragEvent } from 'react';
import { db } from '../../core/db/db';
import { PASTED, type ImportSource as Source } from '../enrollments/read';
import {
  PROVIDER_FIELDS, PROVIDER_HEADERS, PROVIDER_KINDS, PROVIDER_TEMPLATE, locationLabel, nameProblem, planProviders,
  type ProviderColumns, type ProviderDecisions, type ProviderInput, type ProviderKind,
} from './plan';
import { providerStamp, saveProviders } from './save';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { ColumnMatch, SheetBar } from '../shared/ColumnMatch';
import { ImportExample, ImportGuide, ImportSteps } from '../shared/ImportGuide';
import { ImportSource } from '../shared/ImportSource';

const PILL: Record<ProviderKind, string> = { New: 'pill-ready', Check: 'pill-warn', 'Already here': 'pill-plain', 'Same person': 'pill-plain', Error: 'pill-blocked' };
const STEPS = ['Choose file', 'Match columns', 'Check and add', 'Done'] as const;
const STEP_AT = { source: 0, columns: 1, preview: 2, done: 3 } as const;
const plural = (n: number) => `${n} provider${n === 1 ? '' : 's'}`;
const keep = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); };

/** Add many providers from a list: source, columns, preview, then one save that the Audit Log can undo. */
export function ProviderImport({ onClose, onAudit, onAddOne, onOpen }: {
  onClose: () => void; onAudit: () => void; onAddOne: () => void;
  /** Opens a provider after the import. */
  onOpen: (providerId: string) => void;
}) {
  const data = useLiveQuery(async () => ({ providers: await db.providers.toArray(), locations: await db.locations.toArray() }), []);
  const [step, setStep] = useState<keyof typeof STEP_AT>('source');
  const [source, setSource] = useState<Source | null>(null);
  const [pasted, setPasted] = useState('');
  const [sheet, setSheet] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState<ProviderColumns>({});
  const [decisions, setDecisions] = useState<ProviderDecisions>({});
  const [filter, setFilter] = useState<'All' | ProviderKind>('All');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ ids: string[]; placed: number } | null>(null);
  useUnsaved(step !== 'done' && (!!source || !!pasted.trim()));

  const rows = useMemo(() => source?.sheets[sheet]?.rows ?? [], [source, sheet]);
  const input: ProviderInput = useMemo(() => ({ rows, headerRow, columns, decisions, date1904: source?.date1904 ?? false }), [rows, headerRow, columns, decisions, source]);
  const plan = useMemo(() => (data && step === 'preview' ? planProviders(input, data.providers, data.locations) : []), [data, step, input]);
  const close = () => { if (confirmDiscard()) onClose(); };

  const readHeader = (rs: string[][], at: number) => {
    setHeaderRow(at);
    setColumns(at ? PROVIDER_HEADERS.suggest(rs[at - 1] ?? []) : {});
    setDecisions({});
  };
  const openSheet = (s: Source, i: number) => { setSheet(i); readHeader(s.sheets[i].rows, PROVIDER_HEADERS.findRow(s.sheets[i].rows)); };
  const load = (s: Source) => {
    setSource(s);
    // Start on the sheet that looks most like a provider list.
    const score = s.sheets.map((x) => Object.keys(PROVIDER_HEADERS.suggest(x.rows[PROVIDER_HEADERS.findRow(x.rows) - 1] ?? [])).length);
    openSheet(s, score.indexOf(Math.max(...score)));
    setStep('columns');
  };
  const saving = plan.filter((r) => r.saves).length;
  const undecided = plan.filter((r) => r.kind === 'Check' && !decisions[r.row]).length;
  const save = async () => {
    if (!data || !source) return;
    setBusy(true);
    setError('');
    try {
      setResult(await saveProviders(input, source.name === PASTED ? 'pasted rows' : source.name, providerStamp(input, data.providers, data.locations)));
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The providers could not be saved. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };
  const problem = nameProblem(columns);

  return (
    <Modal label="Import providers without CAQH" onClose={close} className="wide imp-modal">
      {/* The workspace behind takes dropped files as CAQH PDFs. */}
      <div className="imp-body" onDragOver={keep} onDrop={keep}>
        <div className="imp-title"><h2>Import Providers Without CAQH</h2>
          {step === 'source' && <button type="button" className="quiet" onClick={() => { if (confirmDiscard()) onAddOne(); }}>Only one? Type it in</button>}</div>
        <ImportSteps steps={STEPS} current={STEP_AT[step]} />
        {step === 'source' && (
          <ImportSource
            guide={<ImportGuide
              steps={[
                { title: 'Choose your file, or paste rows', text: 'One row is one provider. Start from the template if you have no list yet.' },
                { title: 'Match the columns', text: 'The app guesses which column is which. Fix any that are wrong.' },
                { title: 'Check the list', text: '"Check" means the name is close to someone you have. Say if it is the same person.' },
                { title: 'Press Add', text: 'Each provider gets a page, like the ones from CAQH. Finish the rest there.' },
              ]}
              notes={[
                'Only the last and first name are needed. Add the NPI if you can: it stops doubles.',
                'Works at two locations? Use two rows, or put a ; between the names.',
                'Providers already in the app are never changed.',
                'SSNs are not imported from a list. Type them on the provider page, where they are locked.',
                'Some payers only take CAQH. For the others, look in Forms & Exports, Find a Form.',
                'Wrong list? Undo all of it in Data, Audit Log.',
              ]} />}
            example={<ImportExample caption="Your file can look like this" headers={['Last_Name', 'First_Name', 'Degree', 'Individual_NPI', 'License_State', 'Facility_Group_Name']}
              rows={[['Santos', 'Maria', 'LCSW', '1234567893', 'TX', 'North Austin'], ['Lee', 'David', 'RBT', '', '', 'North Austin; Houston']]} />}
            pasteLabel="Or paste rows from a spreadsheet, with the header row" fileLabel="Provider file"
            template={{ headers: [...PROVIDER_TEMPLATE], fileName: 'provider-import-template.csv' }}
            pasted={pasted} onPasted={setPasted} onLoad={load} onCancel={close} />
        )}
        {step === 'columns' && source && (
          <>
            <p className="hint">Look at &quot;First value&quot;. If it is wrong, pick another column from <b>{source.name}</b>. Then press Preview.</p>
            <SheetBar source={source} sheet={sheet} onSheet={(i) => openSheet(source, i)} headerRow={headerRow} onHeaderRow={(at) => readHeader(rows, at)} />
            <ColumnMatch fields={PROVIDER_FIELDS} rows={rows} headerRow={headerRow} columns={columns} onColumns={setColumns} />
            <div className="row-actions imp-actions">
              <span className="hint" role="status">{problem ?? ''}</span>
              <button type="button" onClick={() => { setSource(null); setStep('source'); }}>Back</button>
              <button type="button" className="primary" disabled={!!problem} onClick={() => { setFilter('All'); setStep('preview'); }}>Preview</button>
            </div>
          </>
        )}
        {step === 'preview' && data && (
          <>
            <p className="hint">Start with &quot;Check&quot; and &quot;Error&quot;. Rows you leave there are not added. Nothing is saved until you press Add.</p>
            <div className="imp-bar">
              <div className="seg" role="group" aria-label="Show rows">
                {(['All', ...PROVIDER_KINDS] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{k} {k === 'All' ? plan.length : plan.filter((r) => r.kind === k).length}</button>
                ))}
              </div>
            </div>
            <div className="imp-scroll">
              <table className="imp">
                <thead><tr><th>Row</th><th>Provider</th><th>NPI</th><th>License</th><th>Locations</th><th>Result</th><th>Details</th></tr></thead>
                <tbody>
                  {plan.filter((r) => filter === 'All' || r.kind === filter).map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td><td>{r.name}{r.provider?.degree && `, ${r.provider.degree}`}</td><td>{r.npi}</td>
                      <td>{r.provider && [r.provider.primary_license_state, r.provider.primary_license_number].filter(Boolean).join(' ')}</td>
                      <td>{r.provider && r.locations.map(locationLabel).join(', ')}</td>
                      <td><span className={`pill ${PILL[r.kind]}`}>{r.kind}</span></td>
                      <td>
                        {r.notes.map((n) => <div key={n}>{n}</div>)}
                        {r.kind === 'Check' && (
                          <select aria-label={`Row ${r.row} decision`} value={decisions[r.row] ?? ''} onChange={(e) => {
                            const next = { ...decisions };
                            if (e.target.value) next[r.row] = e.target.value as 'add' | 'skip'; else delete next[r.row];
                            setDecisions(next);
                          }}>
                            <option value="">Pick one</option>
                            <option value="add">Someone else, add them</option>
                            <option value="skip">Same person, skip</option>
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <p role="alert" className="error">{error}</p>}
            <div className="row-actions imp-actions">
              <span className="hint">{undecided ? `${undecided} to check. Rows you do not pick are not added.` : 'You can undo the whole import from the Audit Log.'}</span>
              <button type="button" disabled={busy} onClick={() => { setError(''); setStep('columns'); }}>Back</button>
              <button type="button" className="primary" disabled={busy || !saving} onClick={() => void save()}>Add {plural(saving)}</button>
            </div>
          </>
        )}
        {step === 'done' && result && (
          <>
            <p role="status">Added {plural(result.ids.length)}.{result.placed < result.ids.length && ` ${result.ids.length - result.placed} still need${result.ids.length - result.placed === 1 ? 's' : ''} a location: find them under "No location assigned" in the provider list.`}</p>
            <p className="hint">Next: open each provider and fill what is marked. You can undo this from the Audit Log.</p>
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
