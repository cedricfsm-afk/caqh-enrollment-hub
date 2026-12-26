import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAuto, runAuto, type AutoResult } from '../backup/auto';
import { autoErrorText } from '../backup/AutoBackupDialog';
import { lock } from '../core/crypto/keyring';
import { hasUnsaved } from '../ui/unsaved';
import { IDLE_LOCK_MS, useIdleLock } from './useIdleLock';

/** How long the question waits for an answer before the app locks by itself. */
export const ANSWER_MS = 5 * 60_000;
/** A backup that takes longer than this no longer holds up the lock. */
export const BACKUP_WAIT_MS = 60_000;

/** After 4 hours without use: backs up, then asks. No answer locks the app. */
export function IdleLock() {
  const [idleSince, setIdleSince] = useState<number | null>(null);
  useIdleLock(useCallback((last: number) => setIdleSince((cur) => cur ?? last), []));
  if (idleSince === null) return null;
  return <IdlePrompt idleSince={idleSince} onStay={() => setIdleSince(null)} />;
}

async function backUp(): Promise<{ ok: boolean; text: string }> {
  const slow = new Promise<AutoResult>((done) => { setTimeout(() => done('failed'), BACKUP_WAIT_MS); });
  const result = await Promise.race([runAuto({ early: true }), slow]).catch((): AutoResult => 'failed');
  if (result === 'saved' || result === 'unchanged') return { ok: true, text: result === 'saved' ? 'Your backup is saved.' : 'Your backup is already up to date.' };
  if (result === 'off') return { ok: false, text: 'No backup was saved, because automatic backups are off. To turn them on, choose Keep working, then Data, Automatic Backups.' };
  const state = await loadAuto().catch(() => null);
  return { ok: false, text: `The backup did not save. ${state?.error ? autoErrorText(state.error, state.folder) : ''}`.trim() };
}

function IdlePrompt({ idleSince, onStay }: { idleSince: number; onStay: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [openedAt] = useState(() => Date.now());
  // Found long after the time was up, such as when the computer wakes: back up and lock, with no way to carry on.
  const expired = openedAt - idleSince >= IDLE_LOCK_MS + ANSWER_MS;
  const lockAt = openedAt + ANSWER_MS;
  const [backup, setBackup] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    let alive = true;
    void backUp().then((b) => {
      if (!alive) return;
      if (expired) lock();
      else setBackup(b);
    });
    return () => { alive = false; };
  }, [expired]);
  useEffect(() => {
    const t = setInterval(() => { if (Date.now() >= lockAt) lock(); }, 1000);
    return () => clearInterval(t);
  }, [lockAt]);

  return (
    <dialog ref={ref} className="idle-prompt" aria-labelledby="idle-title" onCancel={(e) => { e.preventDefault(); if (!expired) onStay(); }}>
      <h2 id="idle-title">{expired ? 'Locking ProviderKeep' : 'Ready to lock?'}</h2>
      {!expired && <p>ProviderKeep has not been used for 4 hours. It locks by itself at {new Date(lockAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>}
      <p role="status" className={backup && !backup.ok ? 'warning' : ''}>{backup ? backup.text : 'Saving a backup…'}</p>
      {!expired && hasUnsaved() && <p className="warning">You have changes that are not saved. Locking loses them. Choose Keep working to save them.</p>}
      {!expired && (
        <div className="row-actions">
          <button type="button" onClick={onStay}>Keep working</button>
          <button type="button" className="primary" disabled={!backup} onClick={lock}>Lock now</button>
        </div>
      )}
    </dialog>
  );
}
