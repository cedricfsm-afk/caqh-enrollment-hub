import { useState, type FormEvent } from 'react';
import { NewPasscodeFields, passcodeProblem } from '../app/NewPasscodeFields';
import { Modal } from '../ui/Modal';
import { APP_VERSION } from '../version';
import { changeHqPasscode } from './vault';

export function HqSettings({ onClose }: { onClose: () => void }) {
  const [old, setOld] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setNote('');
    const problem = passcodeProblem(pass, confirm) || ((await changeHqPasscode(old, pass)) ? '' : 'The current passcode is not right.');
    setError(problem);
    if (problem) return;
    setOld(''); setPass(''); setConfirm('');
    setNote('Passcode changed. Older backups still open with the old one. Your recovery code stays the same.');
  };
  return (
    <Modal label="HQ settings" onClose={onClose}>
      <h2>HQ Settings</h2>
      <form className="account-form" onSubmit={(e) => void submit(e)}>
        <h3>Change HQ passcode</h3>
        <label>Current passcode<input type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} /></label>
        <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
        {error && <p role="alert" className="error">{error}</p>}
        {note && <p role="status">{note}</p>}
        <div className="row-actions start"><button type="submit" disabled={!old || !pass}>Change passcode</button></div>
      </form>
      <p className="hint">HQ locks by itself after 15 minutes without use. Version {APP_VERSION}</p>
      <div className="row-actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
