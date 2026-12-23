import { useState, type FormEvent } from 'react';
import { setupPasscode } from '../crypto/keyring';
import { requestPersistence } from './storage';

export const MIN_PASSCODE = 8;

export function FirstRun() {
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pass.length < MIN_PASSCODE) return setError(`Use at least ${MIN_PASSCODE} characters.`);
    if (pass !== confirm) return setError('Passcodes do not match.');
    setError('');
    setBusy(true);
    try {
      await setupPasscode(pass);
      void requestPersistence();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form className="gate" onSubmit={submit}>
      <h1>Welcome to ProviderKeep</h1>
      <p>Everything you enter stays in this browser on this computer. Set a passcode to protect it.</p>
      <p className="warning">If you forget this passcode, stored SSNs and saved logins cannot be recovered. All other data stays available.</p>
      <label>New passcode<input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      <label>Confirm passcode<input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Setting up…' : 'Set passcode'}</button>
    </form>
  );
}
