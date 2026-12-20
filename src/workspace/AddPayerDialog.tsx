import { useState, type FormEvent } from 'react';
import { addCustomPayer } from '../db/payers';
import type { PayerPreset } from '../model/types';

const PRESETS: Array<[PayerPreset, string]> = [
  ['commercial', 'Commercial'], ['tx_medicaid', 'Texas Medicaid & MCO'], ['medicare', 'Medicare & WellMed'], ['none', 'None'],
];

export function AddPayerDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [preset, setPreset] = useState<PayerPreset>('commercial');
  async function submit(e: FormEvent) {
    e.preventDefault();
    await addCustomPayer(name, category, preset);
    onClose();
  }
  return (
    <form className="inline-form" aria-label="Add custom payer" onSubmit={submit}>
      <label>Payer name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Category<input value={category} onChange={(e) => setCategory(e.target.value)} /></label>
      <label>Roster preset
        <select value={preset} onChange={(e) => setPreset(e.target.value as PayerPreset)}>
          {PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="submit" disabled={!name.trim()}>Add payer</button>
    </form>
  );
}
