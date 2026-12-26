import { useState } from 'react';
import { savePayerLayout } from '../../core/db/payers';
import type { Payer } from '../../core/model/types';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { COLUMN_CATALOG, TEMPLATE_LABELS, templateLayout } from './presets';
import { CloseIcon, DownIcon, UpIcon } from '../../ui/icons';

/** Edit one payer's roster columns: add, remove, reorder, mark required. */
export function LayoutEditor({ payer, onClose }: { payer: Payer; onClose: () => void }) {
  const start = payer.layout ?? templateLayout(payer.preset);
  const [columns, setColumns] = useState<string[]>(start.columns);
  const [required, setRequired] = useState<Set<string>>(new Set(start.required));
  const [adding, setAdding] = useState('');
  useUnsaved(columns.join('|') !== start.columns.join('|')
    || [...required].sort().join('|') !== [...start.required].sort().join('|'));
  const available = COLUMN_CATALOG.filter((c) => !columns.includes(c));

  const move = (i: number, d: -1 | 1) => setColumns((cur) => {
    const n = [...cur];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    return n;
  });
  const reset = () => {
    const t = templateLayout(payer.preset);
    setColumns(t.columns);
    setRequired(new Set(t.required));
  };
  async function save() {
    await savePayerLayout(payer.payer_id, { columns, required: [...required] });
    onClose();
  }

  return (
    <section className="layout-editor" aria-label={`Export layout: ${payer.name}`}>
      <h2>Export layout: {payer.name}{payer.state ? ` (${payer.state})` : ''}</h2>
      <p className="hint">
        Template: {TEMPLATE_LABELS[payer.preset]}{payer.layout ? ' (edited)' : ''}. Columns export in this order.
        Required columns show yellow when blank.
        {!payer.layout && ' These columns and Required marks are ProviderKeep’s suggestion. Check with the payer, then change them here.'}
      </p>
      <ol className="layout-cols">
        {columns.map((c, i) => (
          <li key={c}>
            <span className="col-name">{c}</span>
            <label className="inline">
              <input type="checkbox" checked={required.has(c)}
                onChange={() => setRequired((cur) => { const n = new Set(cur); if (n.has(c)) n.delete(c); else n.add(c); return n; })} />
              Required
            </label>
            <button type="button" aria-label={`Move ${c} up`} disabled={i === 0} onClick={() => move(i, -1)}><UpIcon /></button>
            <button type="button" aria-label={`Move ${c} down`} disabled={i === columns.length - 1} onClick={() => move(i, 1)}><DownIcon /></button>
            <button type="button" aria-label={`Remove ${c}`} onClick={() => setColumns((cur) => cur.filter((x) => x !== c))}><CloseIcon /></button>
          </li>
        ))}
        {columns.length === 0 && <li className="hint">No columns yet. Add some below.</li>}
      </ol>
      <div className="row-actions">
        <label>Add column
          <select value={adding} onChange={(e) => setAdding(e.target.value)}>
            <option value="">Pick a column…</option>
            {available.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <button type="button" disabled={!adding} onClick={() => { setColumns((cur) => [...cur, adding]); setAdding(''); }}>Add</button>
      </div>
      <div className="row-actions">
        <button type="button" onClick={reset}>Reset to template</button>
        <button type="button" onClick={() => { if (confirmDiscard()) onClose(); }}>Cancel</button>
        <button type="button" onClick={() => void save()}>Save layout</button>
      </div>
    </section>
  );
}
