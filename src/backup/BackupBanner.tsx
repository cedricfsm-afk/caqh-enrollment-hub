import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { loadAuto, runAuto } from './auto';
import { BACKUP_STATUS_EVENT, reminderReason, snoozeReminder } from '../core/db/backup-status';
import { autoErrorText, pickAndSave } from './AutoBackupDialog';

/** Amber reminder: > 7 days since the last backup or ≥ 15 edits. Rechecks on every edit and once a minute. A failed automatic backup shows first, with its fix. */
export function BackupBanner({ onExport }: { onExport: () => void }) {
  const [reason, setReason] = useState(() => reminderReason());
  useEffect(() => {
    const check = () => setReason(reminderReason());
    window.addEventListener(BACKUP_STATUS_EVENT, check);
    window.addEventListener('storage', check);
    const t = window.setInterval(check, 60_000);
    return () => {
      window.removeEventListener(BACKUP_STATUS_EVENT, check);
      window.removeEventListener('storage', check);
      window.clearInterval(t);
    };
  }, []);
  const auto = useLiveQuery(loadAuto, []);
  const [busy, setBusy] = useState(false);
  if (auto?.on && auto.error) {
    const missing = auto.error === 'missing';
    const fix = async () => {
      setBusy(true);
      try {
        await (missing ? pickAndSave() : runAuto({ force: true, ask: true }));
      } catch { /* the banner stays, with the reason */ } finally {
        setBusy(false);
      }
    };
    return (
      <div className="notice backup-banner" role="status" aria-label="Automatic backup problem">
        <span><b>Automatic backup did not save.</b> {autoErrorText(auto.error, auto.folder)}</span>
        <button type="button" className="primary" disabled={busy} onClick={() => void fix()}>
          {auto.error === 'permission' ? 'Allow folder' : missing ? 'Choose folder' : 'Try again'}
        </button>
      </div>
    );
  }
  if (!reason) return null;
  return (
    <div className="notice backup-banner" role="status" aria-label="Backup reminder">
      <span><b>Time to back up.</b> {reason}</span>
      <button type="button" className="primary" onClick={onExport}>Export Encrypted Backup</button>
      <button type="button" onClick={() => snoozeReminder()}>Snooze 24h</button>
    </div>
  );
}
