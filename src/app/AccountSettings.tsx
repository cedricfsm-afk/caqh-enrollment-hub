import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import { changePasscode, checkPasscode, recoveryInfo, setRecoveryCode } from '../core/crypto/keyring';
import { newRecoveryCode } from '../core/crypto/recovery-code';
import { fmtDate, isoDate } from '../core/model/dates';
import { NewPasscodeFields, passcodeProblem } from './NewPasscodeFields';
import { RecoveryCode } from './RecoveryCode';
import { MAX_USERNAME, saveUsername, useUsername } from '../core/db/username';

const WRONG = 'Current passcode is not right.';

/** Settings: username, passcode and recovery code. One form open at a time. */
export function AccountSettings() {
  const name = useUsername();
  const info = useLiveQuery(recoveryInfo, []);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState<null | 'passcode' | 'recovery'>(null);
  const [current, setCurrent] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { if (name !== undefined) setDraft(name); }, [name]);

  const show = (next: typeof open, done = '') => {
    setOpen(next); setCurrent(''); setPass(''); setConfirm(''); setCode(''); setSaved(false); setError(''); setMsg(done);
  };
  const act = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMsg('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const rename = act(async () => { await saveUsername(draft); setMsg('Username saved.'); });
  const change = act(async () => {
    const problem = passcodeProblem(pass, confirm);
    if (problem) return setError(problem);
    if (!(await changePasscode(current, pass))) return setError(WRONG);
    show(null, 'Passcode changed.');
  });
  const reveal = act(async () => {
    if (!(await checkPasscode(current))) return setError(WRONG);
    setCode(newRecoveryCode());
  });
  const keep = act(async () => { await setRecoveryCode(code); show(null, 'Recovery code saved.'); });

  const currentField = <label>Current passcode<input type="password" autoFocus autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>;
  const cancel = <button type="button" onClick={() => show(null)}>Cancel</button>;
  return (
    <fieldset className="account">
      <legend>You and your passcode</legend>
      <form className="account-row" onSubmit={rename}>
        <label htmlFor="settings-username">Username</label>
        <input id="settings-username" autoComplete="username" maxLength={MAX_USERNAME} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" disabled={busy || !draft.trim() || draft.trim() === name}>Save username</button>
      </form>
      {open !== 'passcode' ? (
        <div className="account-row"><span>Passcode</span><span className="hint">Opens the app and backups</span><button type="button" onClick={() => show('passcode')}>Change passcode</button></div>
      ) : (
        <form className="account-form" onSubmit={change}>
          {currentField}
          <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
          <p className="hint">Backups you already saved still need the old passcode or a recovery code.</p>
          <div className="row-actions">{cancel}<button type="submit" className="primary" disabled={busy || !current}>Change passcode</button></div>
        </form>
      )}
      {open !== 'recovery' ? (
        <div className="account-row"><span>Recovery code</span>
          <span className={info === null ? 'warning' : 'hint'}>{info ? `Made ${fmtDate(isoDate(new Date(info.created_at)))}` : info === null ? 'None yet. A forgotten passcode would lock you out' : ''}</span>
          <button type="button" onClick={() => show('recovery')}>{info ? 'Make a new code' : 'Make a recovery code'}</button></div>
      ) : !code ? (
        <form className="account-form" onSubmit={reveal}>
          {info && <p className="hint">Your old code stops working in the app. It still opens backups made while it was in use.</p>}
          {currentField}
          <div className="row-actions">{cancel}<button type="submit" className="primary" disabled={busy || !current}>Show new code</button></div>
        </form>
      ) : (
        <form className="account-form" onSubmit={keep}>
          <RecoveryCode code={code} name={name ?? ''} saved={saved} onSaved={setSaved} />
          <div className="row-actions">{cancel}<button type="submit" className="primary" disabled={busy || !saved}>Continue</button></div>
        </form>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <p role="status">{msg}</p>
    </fieldset>
  );
}
