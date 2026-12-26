import { useState, type FormEvent } from 'react';
import { setupPasscode } from '../core/crypto/keyring';
import { forgetLater } from './FinishSetup';
import { NewPasscodeFields, passcodeProblem } from './NewPasscodeFields';
import { requestPersistence } from './storage';
import { acceptTerms } from '../core/db/terms';
import { TermsDialog } from './Terms';
import { MAX_USERNAME, saveUsername } from '../core/db/username';

export function FirstRun() {
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passcodeProblem(pass, confirm) || (name.trim() ? '' : 'Enter a username.') || (agreed ? '' : 'Tick the box to agree to the terms.');
    if (problem) return setError(problem);
    setError('');
    setBusy(true);
    try {
      forgetLater();
      await saveUsername(name);
      await acceptTerms();
      await setupPasscode(pass);
      void requestPersistence();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <>
    <form className="gate" onSubmit={submit}>
      <h1>Welcome to ProviderKeep</h1>
      <p>Everything you enter stays in this browser on this computer. Set a passcode to protect it.</p>
      <label>Username<input autoComplete="username" maxLength={MAX_USERNAME} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
      <p className="hint">Next you get a recovery code, in case you forget the passcode.</p>
      <div className="agree">
        <label className="inline"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I agree to the terms and privacy page</label>
        <button type="button" className="link" onClick={() => setReading(true)}>Read them</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Setting up…' : 'Set passcode'}</button>
    </form>
    {reading && <TermsDialog onClose={() => setReading(false)} />}
    </>
  );
}
