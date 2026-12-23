import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type DragEvent } from 'react';
import {
  IMPORT_FIELDS, TEMPLATE_HEADERS, columnsProblem, findHeaderRow, suggestColumns, type ColumnMap, type FieldKey, type WordMap,
} from '../enroll-import/columns';
import {
  ROW_KINDS, isProblem, planRows, problemCsv, unknownWords, willSave,
  type Choice, type ExistingMode, type Picks, type PlanInput, type PlanRow, type RowKind,
} from '../enroll-import/plan';
import { PASTED, type ImportSource as Source } from '../enroll-import/read';
import { loadHubData, planStamp, saveImport, type SaveResult } from '../enroll-import/save';
import { ENROLLMENT_ACTIONS, ENROLLMENT_STATUSES } from '../model/factories';
import { colLetter } from '../sheetform/xlsx';
import { downloadText } from '../ui/download';
import { Modal } from '../ui/Modal';
import { confirmDiscard, useUnsaved } from '../ui/unsaved';
import { ImportExample, ImportGuide, ImportSteps } from './ImportGuide';
import { ImportSource } from './ImportSource';

const PILL: Record<RowKind, string> = {
  New: 'pill-ready', Update: 'pill-info', Unchanged: 'pill-plain', 'Needs a match': 'pill-warn', Error: 'pill-blocked',
};
const PAGE = 200;
const STEPS = ['Choose file', 'Match columns', 'Check and import', 'Done'] as const;
const STEP_AT = { source: 0, columns: 1, preview: 2, done: 3 } as const;
const LEAVE_BLANK = '__blank';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function PickSelect({ c, row, onPick }: { c: Choice; row: number; onPick: (key: string, id: string) => void }) {
  const likely = c.options.filter((o) => o.likely);
  const others = c.options.filter((o) => !o.likely);
  const list = (os: Choice['options']) => os.map((o) => <option key={o.id} value={o.id}>{o.label}</option>);
  return (
    <label className="imp-pick">
      <span>{c.text ? `"${c.text}" is` : `No ${c.what} given. Use`}</span>
      <select aria-label={`Row ${row} ${c.what}`} value={c.picked} onChange={(e) => onPick(c.key, e.target.value)}>
        <option value="">Pick the {c.what}</option>
        {likely.length && others.length
          ? <><optgroup label="Closest">{list(likely)}</optgroup><optgroup label="All others">{list(others)}</optgroup></>
          : list(c.options)}
      </select>
    </label>
  );
}

function RowDetails({ r, mode, onPick }: { r: PlanRow; mode: ExistingMode; onPick: (key: string, id: string) => void }) {
  return (
    <>
      {r.problems.map((p) => <div key={p}>{p}</div>)}
      {r.choices.map((c) => <PickSelect key={c.key} c={c} row={r.row} onPick={onPick} />)}
      {r.changes.map((c) => (
        <div key={c.field}>{IMPORT_FIELDS.find((f) => f.key === c.field)!.label}: {c.before || 'blank'} to {c.after}</div>
      ))}
      {r.kind === 'Update' && mode === 'skip' && <div className="hint">Already in the app, so it is skipped.</div>}
      {r.assigns && willSave(r, mode) && <div>Also assigns the provider to this location.</div>}
    </>
  );
}

/** Import Existing Enrollments: source, columns, preview, then one save that the Audit Log can undo. */
export function EnrollImport({ onClose, onAudit }: { onClose: () => void; onAudit: () => void }) {
  const data = useLiveQuery(loadHubData, []);
  const [step, setStep] = useState<'source' | 'columns' | 'preview' | 'done'>('source');
  const [source, setSource] = useState<Source | null>(null);
  const [pasted, setPasted] = useState('');
  const [sheet, setSheet] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState<ColumnMap>({});
  const [words, setWords] = useState<WordMap>({});
  const [picks, setPicks] = useState<Picks>({});
  const [mode, setMode] = useState<ExistingMode>('skip');
  const [filter, setFilter] = useState<'All' | RowKind>('All');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SaveResult | null>(null);
  /** Problem rows as they stood at the save (afterwards the saved rows would read as Unchanged). */
  const [leftover, setLeftover] = useState<PlanRow[]>([]);
  useUnsaved(step !== 'done' && (!!source || !!pasted.trim()));

  const rows = useMemo(() => source?.sheets[sheet]?.rows ?? [], [source, sheet]);
  const input: PlanInput = useMemo(
    () => ({ rows, headerRow, columns, words, picks, date1904: source?.date1904 ?? false }), [rows, headerRow, columns, words, picks, source]);
  const plan = useMemo(() => (data && step === 'preview' ? planRows(input, data) : []), [data, step, input]);
  const unknown = useMemo(() => (step === 'columns' ? unknownWords(input) : []), [step, input]);
  const close = () => { if (confirmDiscard()) onClose(); };

  const readHeader = (rs: string[][], at: number) => {
    setHeaderRow(at);
    setColumns(at ? suggestColumns(rs[at - 1] ?? []) : {});
    setWords({});
    setPicks({});
  };
  const openSheet = (src: Source, i: number) => {
    setSheet(i);
    readHeader(src.sheets[i].rows, findHeaderRow(src.sheets[i].rows));
  };
  const load = (src: Source) => {
    setSource(src);
    // Start on the sheet that looks most like an enrollment list.
    const score = src.sheets.map((x) => Object.keys(suggestColumns(x.rows[findHeaderRow(x.rows) - 1] ?? [])).length);
    openSheet(src, score.indexOf(Math.max(...score)));
    setStep('columns');
  };
  // The workspace behind takes dropped files as CAQH PDFs.
  const keep = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); };

  const saving = plan.filter((r) => willSave(r, mode));
  const save = async () => {
    if (!data) return;
    setBusy(true);
    setError('');
    try {
      const res = await saveImport(input, mode, source!.name === PASTED ? 'pasted rows' : source!.name, planStamp(input, data, mode));
      setLeftover(plan.filter(isProblem));
      setResult(res);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The import could not be saved. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };
  const saveProblems = (rs: PlanRow[]) => downloadText(problemCsv(rs), 'enrollments-to-fix.csv');

  const width = rows.reduce((n, r) => Math.max(n, r?.length ?? 0), 0);
  const header = (i: number) => (headerRow ? (rows[headerRow - 1]?.[i] ?? '').replace(/\s+/g, ' ').trim() : '');
  const cols = Array.from({ length: width }, (_, i) => i)
    .filter((i) => header(i) || rows.slice(headerRow).some((r) => r?.[i]?.trim()));
  const used = new Set(Object.values(columns));
  const ignored = headerRow ? cols.filter((i) => !used.has(i) && header(i)).map(header) : [];
  const sample = (i: number | undefined) => (i === undefined ? '' : rows.slice(headerRow).find((r) => r?.[i]?.trim())?.[i].trim() ?? '');
  const colProblem = columnsProblem(columns);

  const inFilter = plan.filter((r) => filter === 'All' || r.kind === filter
    // A row stays in view after its pick, so the pick can be checked or changed.
    || (filter === 'Needs a match' && r.choices.some((c) => c.picked)));
  const count = (k: RowKind) => plan.filter((r) => r.kind === k).length;

  return (
    <Modal label="Import existing enrollments" onClose={close} className="wide imp-modal">
      <div className="imp-body" onDragOver={keep} onDrop={keep}>
        <h2>Import Existing Enrollments</h2>
        <ImportSteps steps={STEPS} current={STEP_AT[step]} />

        {step === 'source' && (
          <ImportSource guide={<ImportGuide
              steps={[
                { title: 'Add providers and locations first', text: 'This import finds them by name or NPI. It does not create them.' },
                { title: 'Choose your file, or paste rows', text: 'One row is one provider, at one location, with one payer.' },
                { title: 'Match the columns', text: 'The app guesses which column is which. Fix any that are wrong.' },
                { title: 'Check, then press Import', text: 'You see each row first. Pick a match where the app is not sure.' },
              ]}
              notes={[
                <>You must have: the provider's NPI or name, and the payer. Add the location too, or you pick it for each row.</>,
                <>Status words it knows: {ENROLLMENT_STATUSES.join(', ')}. It asks about any other word.</>,
                'An enrollment you already have is skipped, unless you choose Update it.',
                'Wrong import? Undo all of it in Data, Audit Log.',
              ]} />}
            example={<ImportExample caption="Your file can look like this" headers={['Provider', 'Location', 'Payer', 'Status', 'Date submitted']}
              rows={[['Rivera, Alicia', 'North Austin', 'Aetna', 'Submitted', '01-15-2026'], ['Rivera, Alicia', 'North Austin', 'Cigna', 'Approved', '11-03-2025']]} />}
            pasteLabel="Or paste rows from a spreadsheet, with the header row" fileLabel="Enrollment file"
            template={{ headers: [...TEMPLATE_HEADERS], fileName: 'enrollment-import-template.csv' }}
            pasted={pasted} onPasted={setPasted} onLoad={load} onCancel={close} />
        )}

        {step === 'columns' && source && (
          <>
            <p className="hint">Look at "First value". If it is wrong, pick another column from <b>{source.name}</b>. Then press Preview.</p>
            <div className="imp-bar">
              {source.sheets.length > 1 && (
                <label className="inline">Sheet
                  <select value={sheet} onChange={(e) => openSheet(source, Number(e.target.value))}>
                    {source.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                  </select>
                </label>
              )}
              <label className="inline">Column names are in
                <select value={headerRow} onChange={(e) => readHeader(rows, Number(e.target.value))}>
                  <option value={0}>No row (no headers)</option>
                  {rows.slice(0, 15).map((_, i) => <option key={i} value={i + 1}>Row {i + 1}</option>)}
                </select>
              </label>
            </div>
            {!!unknown.length && (
              <fieldset className="imp-words">
                <legend>Words the app does not know</legend>
                {unknown.map((u) => (
                  <label key={u.key} className="inline">{u.field === 'status' ? 'Status' : 'Action'} "{u.text}" ({plural(u.count, 'row')}) means
                    <select value={words[u.key] === '' ? LEAVE_BLANK : words[u.key] ?? ''} onChange={(e) => {
                      const next = { ...words };
                      if (!e.target.value) delete next[u.key]; else next[u.key] = e.target.value === LEAVE_BLANK ? '' : e.target.value;
                      setWords(next);
                    }}>
                      <option value="">Pick one</option>
                      {(u.field === 'status' ? ENROLLMENT_STATUSES : ENROLLMENT_ACTIONS).map((w) => <option key={w}>{w}</option>)}
                      <option value={LEAVE_BLANK}>Ignore this word</option>
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
            <table className="imp">
              <thead><tr><th>Field in the app</th><th>Column in your file</th><th>First value</th></tr></thead>
              <tbody>
                {IMPORT_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <th scope="row">{f.label}</th>
                    <td>
                      <select aria-label={f.label} value={columns[f.key] ?? ''} onChange={(e) => {
                        const next: Partial<Record<FieldKey, number>> = { ...columns };
                        if (e.target.value === '') delete next[f.key]; else next[f.key] = Number(e.target.value);
                        setColumns(next);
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
            {!!ignored.length && <p className="hint">Not imported: {ignored.join(', ')}.</p>}
            <div className="row-actions imp-actions">
              <span className="hint" role="status">{colProblem ?? ''}</span>
              <button type="button" onClick={() => { setSource(null); setStep('source'); }}>Back</button>
              <button type="button" className="primary" disabled={!!colProblem} onClick={() => { setFilter('All'); setShown(PAGE); setStep('preview'); }}>Preview</button>
            </div>
          </>
        )}

        {step === 'preview' && data && (
          <>
            <p className="hint">Start with "Needs a match" and "Error". Rows you leave there are not imported. Nothing is saved until you press Import.</p>
            <div className="imp-bar">
              <div className="seg" role="group" aria-label="Show rows">
                {(['All', ...ROW_KINDS] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setShown(PAGE); }}>
                    {k} {k === 'All' ? plan.length : count(k)}
                  </button>
                ))}
              </div>
              <label className="inline">If it already exists
                <select value={mode} onChange={(e) => setMode(e.target.value as ExistingMode)}>
                  <option value="skip">Skip it</option>
                  <option value="update">Update it</option>
                </select>
              </label>
            </div>
            {mode === 'update' && <p className="hint">Blank cells in your file never erase what is saved.</p>}
            <div className="imp-scroll">
              <table className="imp">
                <thead><tr><th>Row</th><th>Provider</th><th>Location</th><th>Payer</th><th>Status</th><th>Result</th><th>Details</th></tr></thead>
                <tbody>
                  {inFilter.slice(0, shown).map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td><td>{r.provider}</td><td>{r.location}</td><td>{r.payer}</td><td>{r.status}</td>
                      <td><span className={`pill ${PILL[r.kind]}`}>{r.kind}</span></td>
                      <td><RowDetails r={r} mode={mode} onPick={(key, id) => setPicks((p) => ({ ...p, [key]: id }))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!inFilter.length && <p className="empty">No rows here.</p>}
              {inFilter.length > shown && (
                <p><button type="button" onClick={() => setShown(shown + PAGE)}>Show more</button> <span className="hint">Showing {shown} of {inFilter.length}.</span></p>
              )}
            </div>
            {plan.some((r) => r.choices.length) && <p className="hint">A pick applies to every row with the same text.</p>}
            {error && <p role="alert" className="error">{error}</p>}
            <div className="row-actions imp-actions">
              <span className="hint">You can undo the whole import from the Audit Log.</span>
              {plan.some(isProblem) && <button type="button" onClick={() => saveProblems(plan)}>Save problem rows as CSV</button>}
              <button type="button" disabled={busy} onClick={() => { setError(''); setStep('columns'); }}>Back</button>
              <button type="button" className="primary" disabled={busy || !saving.length} onClick={() => void save()}>Import {plural(saving.length, 'row')}</button>
            </div>
          </>
        )}

        {step === 'done' && result && (
          <>
            <p role="status">
              Added {plural(result.created, 'enrollment')} and updated {result.updated}.
              {result.assigned > 0 && ` Assigned providers to ${plural(result.assigned, 'new location')}.`}
              {leftover.length > 0 && ` ${plural(leftover.length, 'row')} had a problem and ${leftover.length === 1 ? 'was' : 'were'} not imported.`}
            </p>
            <div className="row-actions imp-actions">
              {leftover.length > 0 && <button type="button" onClick={() => saveProblems(leftover)}>Save problem rows as CSV</button>}
              <button type="button" onClick={onAudit}>Open Audit Log</button>
              <button type="button" className="primary" autoFocus onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
