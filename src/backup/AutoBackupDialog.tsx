import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { browserName } from '../ui/device';
import { canPickFolder, chooseFolder, loadAuto, nextDue, pickFolder, runAuto, setAutoOn, type AutoError } from './auto';
import { fmtDateTime } from '../core/model/dates';
import { Modal } from '../ui/Modal';

export const autoErrorText = (error: AutoError, folder: string): string => ({
  permission: `${browserName()} needs your OK to save in “${folder}”.`,
  missing: `The folder “${folder}” was not found. It may have been moved or deleted.`,
  write: `The backup could not be saved in “${folder}”. The disk may be full or the folder offline.`,
})[error];

/** Opens the folder window, turns automatic backups on there and saves the first one. False when closed without a pick. */
export async function pickAndSave(): Promise<boolean> {
  const dir = await pickFolder();
  if (!dir) return false;
  await chooseFolder(dir);
  await runAuto({ force: true, ask: true });
  return true;
}

export function AutoBackupDialog({ onClose }: { onClose: () => void }) {
  const state = useLiveQuery(loadAuto, []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [problem, setProblem] = useState('');

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg('');
    setProblem('');
    try {
      setMsg(await fn());
    } catch (e) {
      setProblem(`That did not work: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const choose = () => act(async () => ((await pickAndSave()) && !(await loadAuto())?.error ? 'Backup saved.' : ''));
  const saveNow = () => act(async () => ((await runAuto({ force: true, ask: true })) === 'saved' ? 'Backup saved.' : ''));
  const toggle = (on: boolean) => act(async () => {
    await setAutoOn(on);
    if (on) await runAuto({ ask: true });
    return on ? 'Automatic backups are on.' : 'Automatic backups are off. Files already saved stay in the folder.';
  });

  if (state === undefined) return null;
  const due = state && nextDue(state);
  return (
    <Modal label="Automatic backups" onClose={onClose}>
      <h2>Automatic Backups</h2>
      {!canPickFolder() ? <p className="warning">This browser can’t save into a folder. Open ProviderKeep in Chrome or Edge on a computer.</p> : (
        <>
          <p>ProviderKeep saves an encrypted backup into a folder you choose, every 12 hours while it is open and unlocked, and before it locks after 4 hours without use. If one is late, it saves at your next unlock.</p>
          {state && (
            <>
              <label className="inline"><input type="checkbox" checked={state.on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} /> Save backups automatically</label>
              <dl className="auto-backup">
                <dt>Folder</dt><dd>{state.folder}</dd>
                <dt>Last saved</dt><dd>{state.lastSavedAt ? fmtDateTime(state.lastSavedAt) : 'Not yet'}</dd>
                {state.on && <><dt>Next due</dt><dd>{!due || due.getTime() <= Date.now() ? 'Now' : fmtDateTime(due.toISOString())}</dd></>}
              </dl>
            </>
          )}
          <ul className="hint">
            <li><b>On this computer:</b> a folder you make for it, such as “ProviderKeep Backups” inside Documents. The browser won’t save straight into Documents, Desktop or Downloads. If the computer is lost, so are the backups.</li>
            <li><b>In the cloud:</b> a folder in OneDrive, Google Drive, iCloud Drive or Dropbox. It survives a lost computer. That service’s own app must be on this computer.</li>
          </ul>
          <p className="hint">Backups open with the app passcode or recovery code you had when they were saved. Without either they can’t be opened. The newest 14 are kept, plus one a week for 8 weeks. Attached documents are saved once, in files of their own named “documents”. Keep those too.</p>
        </>
      )}
      {state?.on && state.error && <p role="alert" className="error">{autoErrorText(state.error, state.folder)}</p>}
      {problem && <p role="alert" className="error">{problem}</p>}
      <p role="status">{busy ? 'Working…' : msg}</p>
      <div className="row-actions">
        <button type="button" onClick={onClose}>Close</button>
        {canPickFolder() && <button type="button" className={state ? '' : 'primary'} disabled={busy} onClick={() => void choose()}>{state ? 'Change folder' : 'Choose folder'}</button>}
        {state?.on && <button type="button" className="primary" disabled={busy} onClick={() => void saveNow()}>Back Up Now</button>}
      </div>
    </Modal>
  );
}
