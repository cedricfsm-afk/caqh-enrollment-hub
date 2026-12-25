import { useState } from 'react';
import { encryptSsn } from '../../core/crypto/ssn-crypto';
import { newId } from '../../core/model/id';
import { maskSsn, normalizeSsn } from '../../core/model/ssn';
import type { OwnershipInterest } from '../../core/model/types';
import { PlusIcon } from '../../ui/icons';

const COLS: Array<[keyof OwnershipInterest & string, string]> = [
  ['full_name', 'Full name'], ['address', 'Address'], ['ownership_pct', 'Ownership %'],
  ['interest_type', 'Interest type'], ['relationship', 'Relationship'],
];

export const blankOwner = (): OwnershipInterest => ({
  id: newId(), full_name: '', address: '', ownership_pct: '', interest_type: '', relationship: '', ssn_encrypted: null, ssn_last4: '',
});

/** One owner's SSN: masked; typing a new one encrypts it at once (the plain number is never kept). */
function OwnerSsn({ owner, n, onChange }: { owner: OwnershipInterest; n: number; onChange: (o: OwnershipInterest) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (draft === null) {
    return (
      <span className="owner-ssn">
        <span data-testid={`owner-ssn-${n}`}>{maskSsn(owner.ssn_last4) || '—'}</span>
        <button type="button" onClick={() => setDraft('')}>{owner.ssn_last4 ? 'Change SSN' : 'Add SSN'}</button>
      </span>
    );
  }
  const save = async () => {
    const ssn = normalizeSsn(draft);
    if (!ssn) return setError('Enter 9 digits.');
    onChange({ ...owner, ssn_encrypted: await encryptSsn(ssn), ssn_last4: ssn.slice(-4) });
    setDraft(null);
    setError('');
  };
  return (
    <span className="owner-ssn">
      <input type="password" autoComplete="off" aria-label={`Owner ${n} SSN`} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button type="button" onClick={() => void save()}>Save SSN</button>
      <button type="button" onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
      {error && <span role="alert" className="error">{error}</span>}
    </span>
  );
}

/** Ownership & control interests (repeatable). */
export function OwnershipEditor({ value, onChange }: { value: OwnershipInterest[] | undefined; onChange: (v: OwnershipInterest[]) => void }) {
  const list = value ?? [];
  const put = (i: number, o: OwnershipInterest) => onChange(list.map((x, j) => (j === i ? o : x)));
  return (
    <fieldset className="ownership" aria-label="Ownership and control interests">
      <legend data-jump="Ownership">Ownership &amp; control interests</legend>
      {list.length > 0 && (
        <table>
          <thead><tr>{COLS.map(([, l]) => <th key={l}>{l}</th>)}<th>SSN</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((o, i) => (
              <tr key={o.id}>
                {COLS.map(([k, l]) => (
                  <td key={k}><input aria-label={`Owner ${i + 1} ${l}`} value={String(o[k] ?? '')}
                    inputMode={k === 'ownership_pct' ? 'decimal' : undefined}
                    onChange={(e) => put(i, { ...o, [k]: k === 'ownership_pct' ? e.target.value.replace(/[^\d.]/g, '') : e.target.value })} /></td>
                ))}
                <td><OwnerSsn owner={o} n={i + 1} onChange={(x) => put(i, x)} /></td>
                <td><button type="button" onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => onChange([...list, blankOwner()])}><PlusIcon />Add owner</button>
    </fieldset>
  );
}
