import { useState } from 'react';
import type { Provider } from '../../core/model/types';
import { ignorePair } from './batch';
import type { DuplicatePair } from './duplicates';
import { defaultChoices, differingFields, displayValue, mergeProviders, type Side } from './merge';
import { Modal } from '../../ui/Modal';

const name = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';

function PairView({ pair, onDone }: { pair: DuplicatePair; onDone: () => void }) {
  const [keepA, setKeepA] = useState(true);
  const keep = keepA ? pair.a : pair.b;
  const drop = keepA ? pair.b : pair.a;
  const [choices, setChoices] = useState<Record<string, Side>>(() => defaultChoices(keep, drop));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = differingFields(keep, drop);

  const swap = (a: boolean) => {
    setKeepA(a);
    const k = a ? pair.a : pair.b, d = a ? pair.b : pair.a;
    setChoices(defaultChoices(k, d));
  };
  // Choices are stored relative to keep/drop; show them per column (left = A, right = B).
  const sideFor = (col: 'a' | 'b'): Side => ((col === 'a') === keepA ? 'keep' : 'drop');

  async function merge() {
    setBusy(true);
    setError('');
    try {
      await mergeProviders(keep, drop, choices);
      onDone();
    } catch (e) {
      setError(`Merge failed: ${(e as Error).message}`);
      setBusy(false);
    }
  }

  return (
    <section aria-label="Compare records">
      <p className="hint">{pair.kind === 'exact' ? 'Exact duplicate' : 'Possible duplicate'}: {pair.reasons.join('; ')}.</p>
      <table className="merge-table">
        <thead>
          <tr>
            <th scope="col">Field</th>
            {(['a', 'b'] as const).map((col) => {
              const p = pair[col];
              return (
                <th scope="col" key={col}>
                  <label className="inline"><input type="radio" name="keep" checked={(col === 'a') === keepA} onChange={() => swap(col === 'a')} />
                    Keep {name(p)}</label>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ field, label }) => (
            <tr key={field}>
              <th scope="row">{label}</th>
              {(['a', 'b'] as const).map((col) => (
                <td key={col}>
                  <label className="inline">
                    <input type="radio" name={`f-${field}`} aria-label={`Use ${label} from ${name(pair[col])}`}
                      checked={choices[field] === sideFor(col)} onChange={() => setChoices({ ...choices, [field]: sideFor(col) })} />
                    {displayValue(pair[col], field) || <em className="sub">blank</em>}
                  </label>
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={3}>All fields match.</td></tr>}
        </tbody>
      </table>
      <p className="hint">Work history, documents and CAQH locations are combined. Assignments and enrollments move to the kept record; where both have the same payer at the same location, the kept one wins.</p>
      {error && <p role="alert">{error}</p>}
      <div className="row-actions">
        {pair.kind === 'near' && <button type="button" disabled={busy} onClick={async () => { await ignorePair(pair.key); onDone(); }}>Not a duplicate</button>}
        <button type="button" disabled={busy} onClick={() => void merge()}>Merge into {name(keep)}</button>
      </div>
    </section>
  );
}

export function DuplicatesDialog({ pairs, ignored, onClose }: { pairs: DuplicatePair[]; ignored: Set<string>; onClose: () => void }) {
  const open = pairs.filter((p) => p.kind === 'exact' || !ignored.has(p.key));
  const [sel, setSel] = useState<string | null>(null);
  const pair = open.find((p) => p.key === sel) ?? open[0];
  return (
    <Modal label="Resolve duplicates" onClose={onClose} className="wide">
      <h2>Merge / Resolve Duplicates</h2>
      {!open.length ? <p className="empty">No duplicates left.</p> : (
        <>
          <ul className="dup-list">
            {open.map((p) => (
              <li key={p.key}>
                <button type="button" className={p === pair ? 'row selected' : 'row'} aria-current={p === pair} onClick={() => setSel(p.key)}>
                  <span className={`pill pill-${p.kind === 'exact' ? 'blocked' : 'warn'}`}>{p.kind === 'exact' ? 'EXACT' : 'NEAR'}</span>{' '}
                  {name(p.a)} ↔ {name(p.b)}
                </button>
              </li>
            ))}
          </ul>
          {pair && <PairView key={pair.key} pair={pair} onDone={() => setSel(null)} />}
        </>
      )}
      <div className="row-actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
