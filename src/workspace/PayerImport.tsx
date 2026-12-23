import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type DragEvent } from 'react';
import { db } from '../db/db';
import { PASTED, type ImportSource as Source } from '../enroll-import/read';
import {
  PAYER_KINDS, PAYER_TEMPLATE_HEADERS, pastedRows, planPayers, readLayout, type Decisions, type PayerInput, type PayerKind,
} from '../payer-import/plan';
import { payerStamp, savePayers } from '../payer-import/save';
import { Modal } from '../ui/Modal';
import { confirmDiscard, useUnsaved } from '../ui/unsaved';
import { ImportExample, ImportGuide, ImportSteps } from './ImportGuide';
import { ImportSource } from './ImportSource';

const PILL: Record<PayerKind, string> = { Add: 'pill-ready', Skip: 'pill-plain', Check: 'pill-warn', Error: 'pill-blocked' };
const STEPS = ['Choose list', 'Check and add', 'Done'] as const;
const keep = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); };
const plural = (n: number) => `${n} payer${n === 1 ? '' : 's'}`;

/** Bulk Add Payers: a list or file, a preview, then one save that the Audit Log can undo. */
export function PayerImport({ onClose, onAudit }: { onClose: () => void; onAudit: () => void }) {
  const payers = useLiveQuery(() => db.payers.orderBy('sort_order').toArray(), []);
  const [source, setSource] = useState<Source | null>(null);
  const [sheet, setSheet] = useState(0);
  const [pasted, setPasted] = useState('');
  const [decisions, setDecisions] = useState<Decisions>({});
  const [filter, setFilter] = useState<'All' | PayerKind>('All');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState<number | null>(null);
  useUnsaved(added === null && (!!source || !!pasted.trim()));

  const input: PayerInput = useMemo(() => ({ rows: source?.sheets[sheet]?.rows ?? [], decisions }), [source, sheet, decisions]);
  const layout = useMemo(() => readLayout(input.rows), [input]);
  const plan = useMemo(() => (payers ? planPayers(input, payers) : []), [input, payers]);
  const close = () => { if (confirmDiscard()) onClose(); };
  const open = (s: Source, i: number) => { setSource(s); setSheet(i); setDecisions({}); setFilter('All'); };
  const load = (s: Source) => {
    if (s.name === PASTED) return open({ ...s, sheets: [{ name: '', rows: pastedRows(pasted, s.sheets[0].rows) }] }, 0);
    open(s, Math.max(0, s.sheets.findIndex((x) => readLayout(x.rows).headerRow > 0)));
  };

  const saving = plan.filter((r) => r.saves).length;
  const undecided = plan.filter((r) => r.kind === 'Check' && !decisions[r.row]).length;
  const save = async () => {
    if (!payers || !source) return;
    setBusy(true);
    setError('');
    try {
      setAdded(await savePayers(input, source.name === PASTED ? 'a pasted list' : source.name, payerStamp(input, payers)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The payers could not be saved. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal label="Add payers" onClose={close} className="wide imp-modal">
      {/* The workspace behind takes dropped files as CAQH PDFs. */}
      <div className="imp-body" onDragOver={keep} onDrop={keep}>
        <h2>Add Payers</h2>
        <ImportSteps steps={STEPS} current={added !== null ? 2 : source ? 1 : 0} />
        {!source && (
          <ImportSource guide={<ImportGuide
              steps={[
                { title: 'Paste a list, or choose a file', text: 'One payer per line is enough. Only the name is needed.' },
                { title: 'Check the list', text: '"Check" means the name is close to a payer you have. Say if it is the same one.' },
                { title: 'Press Add', text: 'The payers show in the payer list of every provider.' },
              ]}
              notes={[
                'Payers already in the app are never changed.',
                'A payer with a state shows for locations in that state. Leave the state blank to show it everywhere.',
                'New payers need a roster layout: Forms & Exports, Roster Export, Payers, Edit layout.',
                'Wrong list? Undo all of it in Data, Audit Log.',
              ]} />}
            example={<ImportExample caption="A file can have more columns" headers={['Payer_Name', 'Category', 'State', 'Aliases']}
              rows={[['Sample Health Plan', 'Commercial', 'OK', 'SHP; Sample HP'], ['Sample Community Care', 'Medicaid', '', '']]} />}
            pasteLabel="Or paste a list, one payer per line, or rows with a header row" fileLabel="Payer file"
            template={{ headers: [...PAYER_TEMPLATE_HEADERS], fileName: 'payer-import-template.csv' }}
            pasted={pasted} onPasted={setPasted} onLoad={load} onCancel={close} />
        )}

        {source && added === null && (
          <>
            <p className="hint">Check what will be added. Nothing is saved until you press Add.</p>
            <div className="imp-bar">
              <div className="seg" role="group" aria-label="Show rows">
                {(['All', ...PAYER_KINDS] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                    {k} {k === 'All' ? plan.length : plan.filter((r) => r.kind === k).length}
                  </button>
                ))}
              </div>
              {source.sheets.length > 1 && (
                <label className="inline">Sheet
                  <select value={sheet} onChange={(e) => open(source, Number(e.target.value))}>
                    {source.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="imp-scroll">
              <table className="imp">
                <thead><tr><th>Row</th><th>Payer</th><th>Category</th><th>State</th><th>Result</th><th>Details</th></tr></thead>
                <tbody>
                  {plan.filter((r) => filter === 'All' || r.kind === filter).map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td><td>{r.name}</td><td>{r.category}</td><td>{r.state || (r.kind === 'Error' ? '' : 'Any')}</td>
                      <td><span className={`pill ${PILL[r.kind]}`}>{r.kind}</span></td>
                      <td>
                        {r.why && <div>{r.why}</div>}
                        {r.payer?.aliases && <div>Other names: {r.payer.aliases.join(', ')}</div>}
                        {r.kind === 'Check' && (
                          <select aria-label={`Row ${r.row} decision`} value={decisions[r.row] ?? ''} onChange={(e) => {
                            const next = { ...decisions };
                            if (e.target.value) next[r.row] = e.target.value as 'add' | 'skip'; else delete next[r.row];
                            setDecisions(next);
                          }}>
                            <option value="">Pick one</option>
                            <option value="add">Different payer, add it</option>
                            <option value="skip">Same payer, skip it</option>
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!!layout.ignored.length && <p className="hint">Not imported: {layout.ignored.join(', ')}.</p>}
            {error && <p role="alert" className="error">{error}</p>}
            <div className="row-actions imp-actions">
              <span className="hint">{undecided ? `${undecided} to check. Rows you do not pick are not added.` : 'New payers start with a blank roster layout.'}</span>
              <button type="button" disabled={busy} onClick={() => { setError(''); setSource(null); }}>Back</button>
              <button type="button" className="primary" disabled={busy || !saving} onClick={() => void save()}>Add {plural(saving)}</button>
            </div>
          </>
        )}

        {added !== null && (
          <>
            <p role="status">Added {plural(added)}. Set each roster layout in Forms &amp; Exports. You can undo this from the Audit Log.</p>
            <div className="row-actions imp-actions">
              <button type="button" onClick={onAudit}>Open Audit Log</button>
              <button type="button" className="primary" autoFocus onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
