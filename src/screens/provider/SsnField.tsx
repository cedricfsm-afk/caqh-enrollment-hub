import { useEffect, useRef, useState } from 'react';
import { encryptSsn, decryptSsn } from '../../core/crypto/ssn-crypto';
import { upsert } from '../../core/db/repo';
import { maskSsn, normalizeSsn } from '../../core/model/ssn';
import type { Provider } from '../../core/model/types';
import { CopyButton } from '../../ui/CopyButton';

export const REVEAL_MS = 30_000;
const dashed = (s: string) => `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5)}`;

/** Keyed by provider id by the parent, so switching providers always re-masks. */
export function SsnField({ provider, flagged }: { provider: Provider; flagged: boolean }) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const shownRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setRevealed(null), REVEAL_MS);
    return () => clearTimeout(t);
  }, [revealed]);

  async function reveal() {
    if (provider.ssn_encrypted) setRevealed(dashed(await decryptSsn(provider.ssn_encrypted)));
  }

  async function save() {
    const ssn = normalizeSsn(draft);
    if (!ssn) return setError('Enter a 9-digit SSN (dashes and spaces are fine).');
    await upsert('providers', {
      ...provider, ssn_encrypted: await encryptSsn(ssn), ssn_last4: ssn.slice(-4),
      field_confidence: { ...provider.field_confidence, ssn: 'confirmed' },
    }, 'ui');
    setEditing(false);
    setDraft('');
    setError('');
    setRevealed(null);
  }

  return (
    <div className={flagged ? 'field ssn needs-review' : 'field ssn'} data-testid="ssn-field">
      <span className="label">SSN</span>
      {!editing && (
        <div className="field-row">
          {revealed
            ? <><span ref={shownRef} className="ssn-revealed">{revealed}</span><CopyButton label="SSN" value={revealed.replace(/-/g, '')} selectTarget={() => shownRef.current} />
                <button type="button" onClick={() => setRevealed(null)}>Hide</button></>
            : <><span>{maskSsn(provider.ssn_last4) || '—'}</span>
                {provider.ssn_encrypted && <button type="button" onClick={() => void reveal()}>Reveal</button>}</>}
          <button type="button" onClick={() => { setEditing(true); setRevealed(null); }}>Change</button>
        </div>
      )}
      {editing && (
        <div className="field-row">
          <label>New SSN<input type="password" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
          <button type="button" onClick={() => void save()}>Save SSN</button>
          <button type="button" onClick={() => { setEditing(false); setDraft(''); setError(''); }}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {flagged && <span className="badge warn">Needs Review</span>}
    </div>
  );
}
