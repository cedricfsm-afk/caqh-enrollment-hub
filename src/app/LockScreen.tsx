import { useState, type FormEvent } from 'react';
import { unlock } from '../crypto/keyring';
import { ForgotPasscode } from './ForgotPasscode';
import { useUsername } from './username';

export function LockScreen() {
  const name = useUsername();
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await unlock(pass);
    setBusy(false);
    if (!ok) {
      setError('Incorrect passcode.');
      setPass('');
    }
  }

  if (forgot) return <ForgotPasscode onBack={() => setForgot(false)} />;
  if (name === undefined) return null;
  return (
    <form className="gate" onSubmit={submit}>
      <h1>{name ? `Welcome back, ${name}` : 'ProviderKeep is locked'}</h1>
      {/* For Chrome's password manager, which files a passcode under a username. */}
      {name && <input hidden readOnly autoComplete="username" value={name} />}
      <label>Passcode<input type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      <button type="button" className="link" onClick={() => setForgot(true)}>Forgot passcode?</button>
    </form>
  );
}
