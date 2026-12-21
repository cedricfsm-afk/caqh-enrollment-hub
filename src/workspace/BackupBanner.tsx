import { useEffect, useState } from 'react';
import { BACKUP_STATUS_EVENT, reminderReason, snoozeReminder } from '../backup/status';

/** Amber reminder: > 7 days since the last backup or ≥ 15 edits. Rechecks on every edit and once a minute. */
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
  if (!reason) return null;
  return (
    <div className="notice backup-banner" role="status" aria-label="Backup reminder">
      <span><b>Time to back up.</b> {reason}</span>
      <button type="button" className="primary" onClick={onExport}>Export Encrypted Backup</button>
      <button type="button" onClick={() => snoozeReminder()}>Snooze 24h</button>
    </div>
  );
}
