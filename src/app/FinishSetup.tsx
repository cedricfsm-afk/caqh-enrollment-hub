import { useState, type FormEvent } from 'react';
import { setRecoveryCode } from '../core/crypto/keyring';
import { newRecoveryCode } from '../core/crypto/recovery-code';
import { RecoveryCode } from './RecoveryCode';
import { MAX_USERNAME, saveUsername } from '../core/db/username';

const LATER = 'finish_setup_later';
export const finishLater = (): boolean => sessionStorage.getItem(LATER) === '1';
export const forgetLater = (): void => sessionStorage.removeItem(LATER);

/** After setup, or once for people who used the app before this existed: a username and a recovery code. */
export function FinishSetup({ name, needsCode, onDone }: { name: string; needsCode: boolean; onDone: () => void }) {
  const [draft, setDraft] = useState('');
  const [code] = useState(newRecoveryCode);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const finish = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      if (!name && draft.trim()) await saveUsername(draft);
      await fn();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name && !draft.trim()) return setError('Enter a username.');
    void finish(async () => { if (needsCode) await setRecoveryCode(code); });
  };

  return (
    <form className="gate" onSubmit={submit}>
      <h1>{!needsCode ? 'Pick a username' : name ? 'Save your recovery code' : 'Pick a username and save your recovery code'}</h1>
      {!name && <label>Username<input autoFocus autoComplete="username" maxLength={MAX_USERNAME} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>}
      {needsCode && (
        <>
          <p>If you forget your passcode, this code is the only way back to your data. It is shown once.</p>
          <RecoveryCode code={code} name={name || draft.trim()} saved={saved} onSaved={setSaved} />
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy || (needsCode && !saved)}>Continue</button>
      <button type="button" className="link" disabled={busy} onClick={() => void finish(async () => sessionStorage.setItem(LATER, '1'))}>Do this later</button>
    </form>
  );
}
