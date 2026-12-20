import { useState, type FormEvent } from 'react';
import { unlock } from '../crypto/keyring';

export function LockScreen() {
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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

  return (
    <form className="gate" onSubmit={submit}>
      <h1>CAQH Enrollment Hub is locked</h1>
      <label>Passcode<input type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
    </form>
  );
}
