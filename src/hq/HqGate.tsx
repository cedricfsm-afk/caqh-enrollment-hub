import { useState, type FormEvent, type ReactNode } from 'react';
import { NewPasscodeFields, passcodeProblem } from '../app/NewPasscodeFields';
import { RecoveryCode } from '../app/RecoveryCode';
import { newRecoveryCode } from '../core/crypto/recovery-code';
import { HqRestore } from './HqRestore';
import { eraseHq, resetHqWithCode, setUpHq, unlockHq } from './vault';

/** Runs a job with the busy flag and shows what went wrong. The job gives back an error text, or nothing when it worked. */
function useJob() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (job: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    try {
      setError((await job()) ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  return { busy, setError, run, problem: error ? <p role="alert" className="error">{error}</p> : null };
}

const FromBackup = ({ onBack, back }: { onBack: () => void; back: string }): ReactNode => (
  <div className="gate">
    <h1>Restore an HQ backup</h1>
    <HqRestore />
    <button type="button" className="link" onClick={onBack}>{back}</button>
  </div>
);

export function HqSetup() {
  const [step, setStep] = useState<'passcode' | 'code' | 'restore'>('passcode');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code] = useState(newRecoveryCode);
  const [saved, setSaved] = useState(false);
  const { busy, setError, run, problem } = useJob();

  if (step === 'restore') return <FromBackup back="Set up a new HQ instead" onBack={() => setStep('passcode')} />;
  if (step === 'code') {
    return (
      <form className="gate" onSubmit={(e) => { e.preventDefault(); if (saved) void run(() => setUpHq(pass, code)); }}>
        <h1>Save your HQ recovery code</h1>
        <p>If you forget the HQ passcode, this code is the only way back in. It is not the same as the code for the app.</p>
        <RecoveryCode code={code} name="" product="ProviderKeep HQ" saved={saved} onSaved={setSaved} />
        {problem}
        <button type="submit" disabled={busy || !saved}>{busy ? 'Setting up…' : 'Open HQ'}</button>
      </form>
    );
  }
  const next = (e: FormEvent) => {
    e.preventDefault();
    const wrong = passcodeProblem(pass, confirm);
    setError(wrong);
    if (!wrong) setStep('code');
  };
  return (
    <form className="gate" onSubmit={next}>
      <h1>Set up ProviderKeep HQ</h1>
      <p>See your team’s work and your customers in one place. Everything stays in this browser on this computer.</p>
      <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
      <p className="hint">HQ has its own passcode, apart from the app. Next you get a recovery code.</p>
      {problem}
      <button type="submit">Continue</button>
      <button type="button" className="link" onClick={() => setStep('restore')}>I have an HQ backup</button>
    </form>
  );
}

export function HqLock() {
  const [screen, setScreen] = useState<'lock' | 'forgot' | 'restore'>('lock');
  const [pass, setPass] = useState('');
  const { busy, run, problem } = useJob();
  if (screen === 'forgot') return <HqForgot onBack={() => setScreen('lock')} />;
  if (screen === 'restore') return <FromBackup back="Back to the lock screen" onBack={() => setScreen('lock')} />;
  return (
    <form className="gate" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (!(await unlockHq(pass))) { setPass(''); return 'Incorrect passcode.'; } }); }}>
      <h1>HQ is locked</h1>
      <label>HQ passcode<input type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {problem}
      <button type="submit" disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      <button type="button" className="link" onClick={() => setScreen('forgot')}>Forgot passcode?</button>
      <button type="button" className="link" onClick={() => setScreen('restore')}>Restore a backup</button>
    </form>
  );
}

function HqForgot({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [erase, setErase] = useState('');
  const { busy, run, problem } = useJob();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => passcodeProblem(pass, confirm) || ((await resetHqWithCode(code, pass)) ? '' : 'That recovery code is not right. Use the one for HQ, not the one for the app.'));
  };
  return (
    <div className="gate">
      <h1>Forgot your HQ passcode?</h1>
      <form className="gate-form" onSubmit={submit}>
        <p>Type your HQ recovery code and choose a new passcode. Everything in HQ stays.</p>
        <label>Recovery code<input className="code-input" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <NewPasscodeFields pass={pass} confirm={confirm} onPass={setPass} onConfirm={setConfirm} />
        {problem}
        <button type="submit" disabled={busy || !code.trim()}>{busy ? 'Working…' : 'Set new passcode'}</button>
      </form>
      <button type="button" className="link" onClick={onBack}>Back to the lock screen</button>
      <details className="start-over">
        <summary>Lost the code too? Start over</summary>
        <p>This erases HQ in this browser: your team list and customers. It can’t be undone. Your providers in the app stay. Each teammate needs a new invite code.</p>
        <label>Type DELETE to confirm<input autoComplete="off" value={erase} onChange={(e) => setErase(e.target.value)} /></label>
        <button type="button" className="danger" disabled={erase !== 'DELETE' || busy} onClick={() => void run(async () => { await eraseHq(); window.location.reload(); })}>Erase HQ and start over</button>
      </details>
    </div>
  );
}
