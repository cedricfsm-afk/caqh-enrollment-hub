import { useState, type FormEvent } from 'react';
import { addCustomPayer, normState } from '../../core/db/payers';
import { TEMPLATE_LABELS } from '../../forms/roster/presets';
import type { PayerPreset } from '../../core/model/types';

const TEMPLATES: PayerPreset[] = ['commercial', 'medicaid', 'tx_medicaid', 'medicare', 'none'];

export function AddPayerDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [state, setState] = useState('');
  const [preset, setPreset] = useState<PayerPreset>('commercial');
  const badState = state.trim() !== '' && !normState(state);
  async function submit(e: FormEvent) {
    e.preventDefault();
    await addCustomPayer(name, category, preset, state);
    onClose();
  }
  return (
    <form className="inline-form" aria-label="Add custom payer" onSubmit={submit}>
      <label>Payer name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Category<input value={category} onChange={(e) => setCategory(e.target.value)} /></label>
      <label>State (blank = any)
        <input value={state} maxLength={2} placeholder="e.g. OK" size={4}
          aria-invalid={badState || undefined} onChange={(e) => setState(e.target.value.toUpperCase())} />
      </label>
      <label>Roster preset
        <select value={preset} onChange={(e) => setPreset(e.target.value as PayerPreset)}>
          {TEMPLATES.map((v) => <option key={v} value={v}>{TEMPLATE_LABELS[v]}</option>)}
        </select>
      </label>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="submit" disabled={!name.trim() || badState}>Add payer</button>
    </form>
  );
}
