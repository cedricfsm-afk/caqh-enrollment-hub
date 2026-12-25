import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { clearAllData } from '../backup/backup';
import { recoveryInfo, resetWithCode } from '../core/crypto/keyring';
import { NewPasscodeFields, passcodeProblem } from './NewPasscodeFields';

export function ForgotPasscode({ onBack }: { onBack: () => void }) {
  const info = useLiveQuery(recoveryInfo, []);
  const [code, setCode] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [erase, setErase] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passcodeProblem(pass, confirm);
    if (problem) return setError(problem);
    setError('');
    setBusy(true);
    try {
      if (await resetWithCode(code, pass)) return; // unlocked: this screen goes away
      setError('That recovery code is not right. Check it and try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }
  async function startOver() {
    setBusy(true);
    try {
      await clearAllData();
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  if (info === undefined) return null;
  return (
    <div className="gate">
      <h1>Forgot your passcode?</h1>
      {info ? (
        <form className="gate-form" onSubmit={submit}>
          <p>Type your recovery code and choose a new passcode. All your data stays.</p>
          <label>Recovery code<input className="code-input" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" disabled={busy || !code.trim()}>{busy ? 'Working…' : 'Set new passcode'}</button>
        </form>
      ) : (
        <>
          <p>No recovery code was made in this browser, so the passcode can’t be reset.</p>
          {error && <p role="alert" className="error">{error}</p>}
        </>
      )}
      <button type="button" className="link" onClick={onBack}>Back to the lock screen</button>
      <details className="start-over" open={!info}>
        <summary>{info ? 'Lost the code too? Start over' : 'Start over'}</summary>
        <p>This erases everything ProviderKeep saved in this browser. It can’t be undone. Backup files stay where you saved them, and still open with the passcode{info ? ' or recovery code' : ''} they were made with.</p>
        <label>Type DELETE to confirm<input autoComplete="off" value={erase} onChange={(e) => setErase(e.target.value)} /></label>
        <button type="button" className="danger" disabled={erase !== 'DELETE' || busy} onClick={() => void startOver()}>Erase and start over</button>
      </details>
    </div>
  );
}
