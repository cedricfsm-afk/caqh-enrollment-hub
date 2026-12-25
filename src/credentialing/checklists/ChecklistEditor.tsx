import { useState, type FormEvent } from 'react';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { PROVIDER_TYPES } from './catalog';
import { FACILITY_TYPES } from './facilities';
import { saveChecklist } from './store';
import { US_STATES } from '../../core/model/states';
import type { ChecklistItem, Need, ProviderType } from './types';

const CODES = new Set(US_STATES.map(([c]) => c));
type Row = { doc: string; need: Need; states: string };
const toRows = (items: ChecklistItem[]): Row[] => items.map((i) => ({ doc: i.doc, need: i.need, states: (i.states ?? []).join(', ') }));
const codes = (s: string) => s.toUpperCase().split(/[^A-Z]+/).filter(Boolean);

/** Changes which documents one provider type needs. Applies to every provider of that type. */
export function ChecklistEditor({ type, onClose }: { type: ProviderType; onClose: () => void }) {
  const start = toRows(type.items);
  const own = toRows([...PROVIDER_TYPES, ...FACILITY_TYPES].find((t) => t.id === type.id)?.items ?? []);
  const [rows, setRows] = useState(start);
  const [add, setAdd] = useState('');
  const same = (a: Row[], b: Row[]) => JSON.stringify(a) === JSON.stringify(b);
  useUnsaved(!same(rows, start) || !!add.trim());
  const close = () => { if (confirmDiscard()) onClose(); };
  const set = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const bad = (r: Row) => codes(r.states).some((c) => !CODES.has(c));
  const known = rows.some((r) => r.doc.toLowerCase() === add.trim().toLowerCase());
  const put = () => { if (!add.trim() || known) return; setRows((r) => [...r, { doc: add.trim(), need: 'required', states: '' }]); setAdd(''); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (add.trim() || rows.some(bad)) return;
    await saveChecklist(type.id, same(rows, own) ? null : rows.map((r) => ({ doc: r.doc, need: r.need, ...(codes(r.states).length ? { states: codes(r.states) } : {}) })));
    onClose();
  }
  return (
    <Modal label="Edit checklist" className="wide" onClose={close} onSubmit={(e) => void submit(e)}>
      <h2>{type.label} checklist</h2>
      <p className="hint">Applies to every {FACILITY_TYPES.some((t) => t.id === type.id) ? 'facility' : 'provider'} of this type. A needed document that is not on file shows under Missing Docs.</p>
      <table aria-label="Checklist">
        <thead><tr><th>Document</th><th>Needed?</th><th>Only in states (blank = all)</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.doc}>
            <th scope="row">{r.doc}</th>
            <td><select aria-label={`${r.doc} needed`} value={r.need} onChange={(e) => set(i, { need: e.target.value as Need })}><option value="required">Needed</option><option value="if_applies">If it applies</option></select></td>
            <td><input aria-label={`${r.doc} states`} placeholder="e.g. TX, FL" value={r.states} aria-invalid={bad(r) || undefined} onChange={(e) => set(i, { states: e.target.value.toUpperCase() })} />{bad(r) && <span className="error"> Use two-letter state codes</span>}</td>
            <td className="cell-end"><button type="button" className="quiet" aria-label={`Remove ${r.doc}`} onClick={() => setRows((x) => x.filter((_, n) => n !== i))}>Remove</button></td>
          </tr>
        ))}</tbody>
      </table>
      <div className="detail-row">
        <label>Add a document<input value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); put(); } }} /></label>
        <button type="button" disabled={!add.trim() || known} onClick={put}>Add</button>
        {known && add.trim() && <span className="hint">Already on the list.</span>}
      </div>
      <div className="row-actions">
        {!same(rows, own) && <button type="button" className="quiet" onClick={() => setRows(own)}>Back to the app&rsquo;s list</button>}
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={rows.some(bad) || !!add.trim()}>Save checklist</button>
      </div>
    </Modal>
  );
}
