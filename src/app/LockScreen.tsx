import { useState, type FormEvent } from 'react';
import { unlock } from '../core/crypto/keyring';
import { useFieldError } from '../ui/field-error';
import { ForgotPasscode } from './ForgotPasscode';
import { useUsername } from '../core/db/username';

export function LockScreen() {
  const name = useUsername();
  const [pass, setPass] = useState('');
  const { fail, mark, message } = useFieldError();
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await unlock(pass);
    setBusy(false);
    if (!ok) {
      fail('Incorrect passcode.', 'passcode');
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
      <label>Passcode<input {...mark('passcode')} type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {message}
      <button type="submit" disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      <button type="button" className="link" onClick={() => setForgot(true)}>Forgot passcode?</button>
    </form>
  );
}
