import { useState } from 'react';
import { locationLabel } from '../provider-import/plan';
import { isTerminated, type Location } from '../model/types';
import { planW9s, type W9Address, type W9Card } from '../w9-import/plan';
import { TAX_CLASSES, type W9Values } from '../w9-import/read';
import { saveW9s, w9Stamp } from '../w9-import/save';
import { saveLabel } from './save-label';

const FIELDS: Array<[keyof W9Values, string]> = [
  ['name', 'Group legal name'], ['dba', 'DBA name'], ['ein', 'Tax ID/EIN'], ['tax_class', 'Tax classification'],
  ['street', 'Address'], ['city', 'City'], ['state', 'State'], ['zip', 'ZIP'],
];
const HALF = new Set<keyof W9Values>(['name', 'dba', 'ein', 'tax_class', 'street']);
const ADDRESS: Array<[W9Address, string]> = [
  ['mail', 'Where the group gets mail (correspondence)'], ['billing', 'The billing and pay-to address'],
  ['service', 'Where patients are seen (service)'], ['none', 'Not needed, leave it out'],
];

/** What was read from each W-9, to correct and to say where it goes. Nothing is saved before the button. */
export function W9Review({ start, problems, locations, onBack, onSaved }: {
  start: W9Card[]; problems: string[]; locations: Location[]; onBack: () => void;
  onSaved: (r: { ids: string[]; added: number; updated: number }) => void;
}) {
  const [cards, setCards] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const plans = planW9s(cards, locations);
  const set = (i: number, change: Partial<W9Card>) => setCards(cards.map((c, n) => (n === i ? { ...c, ...change } : c)));
  const sorted = locations.filter((l) => !isTerminated(l)).sort((a, b) => locationLabel(a).localeCompare(locationLabel(b)));
  const writes = plans.filter((p) => p.saves).flatMap((p) => p.writes);
  const added = writes.filter((l) => !l.location_id).length;
  const updated = new Set(writes.map((l) => l.location_id).filter(Boolean)).size;
  const open = cards.filter((c, i) => !c.target || plans[i].errors.length).length;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      onSaved(await saveW9s(cards, w9Stamp(cards, locations)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The W-9s could not be saved. Nothing was changed.');
      setBusy(false);
    }
  };
  return (
    <>
      <p className="hint">Compare each one with the PDF and fix what is wrong. Nothing is saved until you press the button.</p>
      {!!problems.length && <div role="alert" className="error">{problems.map((p) => <div key={p}>{p}</div>)}</div>}
      {cards.map((c, i) => {
        const p = plans[i];
        return (
          <fieldset key={i} className="w9-card" aria-label={c.file}>
            <legend>{c.file}</legend>
            {[...c.notes, ...p.notes].map((n) => <p key={n} className="hint">{n}</p>)}
            <div className="w9-fields">
              {FIELDS.map(([k, label]) => (
                <label key={k} className={HALF.has(k) ? 'half' : undefined}>{label}
                  <input value={c.values[k]} list={k === 'tax_class' ? 'w9-classes' : undefined} onChange={(e) => set(i, { values: { ...c.values, [k]: e.target.value } })} />
                </label>
              ))}
            </div>
            <div className="w9-where">
              <label>Save to
                <select value={c.target} onChange={(e) => set(i, { target: e.target.value })}>
                  <option value="">Pick one</option>
                  <option value="new">A new facility</option>
                  {(p.matches.length > 1 || c.target === 'all') && <option value="all">All {p.matches.length} facilities of this group</option>}
                  {sorted.map((l) => <option key={l.location_id} value={l.location_id}>{locationLabel(l)}</option>)}
                  <option value="skip">Skip this W-9</option>
                </select>
              </label>
              <label>The address is
                <select value={c.address} onChange={(e) => set(i, { address: e.target.value as W9Address })}>
                  {ADDRESS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
            </div>
            {p.errors.map((e) => <p key={e} role="alert" className="error">{e}</p>)}
            {!!p.conflicts.length && (
              <div className="w9-differs">
                {p.conflicts.map((x) => (
                  <div key={`${x.where}|${x.field}`}>{x.where && `${x.where}, `}{x.label}: yours is <b>{x.current}</b>, the W-9 has <b>{x.incoming}</b>.</div>
                ))}
                <label className="inline"><input type="checkbox" checked={c.replace} onChange={(e) => set(i, { replace: e.target.checked })} /> Use the W-9 for these</label>
              </div>
            )}
            {!!c.target && c.target !== 'skip' && c.target !== 'new' && !p.errors.length && (
              <p className="hint">{p.filled.length ? `${c.replace ? 'Changes' : 'Fills'}: ${p.filled.join(', ')}.` : 'Nothing to fill.'}</p>
            )}
          </fieldset>
        );
      })}
      <datalist id="w9-classes">{TAX_CLASSES.map((t) => <option key={t} value={t} />)}</datalist>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row-actions imp-actions">
        <span className="hint">{open ? `${open} still to fix or pick. Those are not saved.` : 'You can undo this from the Audit Log.'}</span>
        <button type="button" disabled={busy} onClick={onBack}>Back</button>
        <button type="button" className="primary" disabled={busy || !writes.length} onClick={() => void save()}>{saveLabel(added, updated)}</button>
      </div>
    </>
  );
}
