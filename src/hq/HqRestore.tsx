import { useState, type FormEvent } from 'react';
import { fmtDate, isoDate } from '../core/model/dates';
import { readHqBackup, restoreHqBackup, type HqBackup } from './backup';

const PROBLEMS = {
  wrong: 'That passcode or recovery code does not open this backup. Nothing was changed.',
  damaged: 'This backup is damaged. Nothing was changed.',
};
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** Pick a backup, see what is in it, then replace what is in HQ. HQ opens or locks by itself afterwards. */
export function HqRestore({ replaces = false }: { replaces?: boolean }) {
  const [backup, setBackup] = useState<HqBackup | null>(null);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (f: File | undefined) => {
    const b = f ? readHqBackup(await f.text()) : null;
    setBackup(b);
    setError(f && !b ? 'This is not an HQ backup.' : '');
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!backup || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await restoreHqBackup(backup, secret);
      if (r === 'wrong' || r === 'damaged') setError(PROBLEMS[r]);
    } catch (err) {
      setError(`Restore failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
  };
  return (
    <form className="gate-form" onSubmit={(e) => void submit(e)}>
      <label>HQ backup file<input type="file" accept=".json,application/json" onChange={(e) => void pick(e.target.files?.[0])} /></label>
      {backup && <p className="hint">Made {fmtDate(isoDate(new Date(backup.exported_at)))}. It has {many(backup.members.length, 'team member', 'team members')} and {many(backup.customers.length, 'customer', 'customers')}.</p>}
      <label>Its passcode or recovery code<input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} /></label>
      <p className="hint">Use the HQ passcode from the day the backup was made. If you use the recovery code, choose “Forgot passcode?” next to set a new passcode.</p>
      {replaces && <p className="warning">This replaces everything that is in HQ now.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className={replaces ? 'danger' : undefined} disabled={busy || !backup || !secret}>{busy ? 'Working…' : replaces ? 'Replace HQ with this backup' : 'Restore'}</button>
    </form>
  );
}
