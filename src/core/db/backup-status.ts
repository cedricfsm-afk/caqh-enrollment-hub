/**
 * Backup reminder state, kept in localStorage (not IndexedDB) so it survives a Replace All restore
 * and is cleared with the rest of the device's app state by Clear All Data.
 */
export const LAST_BACKUP_KEY = 'last_backup_at';
export const EDITS_KEY = 'edits_since_backup';
/** First edit since there was ever a backup; stands in for last_backup_at until the first backup. */
export const CLOCK_START_KEY = 'backup_clock_start';
export const SNOOZE_KEY = 'backup_snooze_until';
export const BACKUP_STATUS_EVENT = 'backup-status';

export const REMIND_AFTER_DAYS = 7;
export const REMIND_AFTER_EDITS = 15;
const DAY_MS = 86_400_000;

const store = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
const changed = () => globalThis.dispatchEvent?.(new Event(BACKUP_STATUS_EVENT));

export interface BackupStatus {
  lastBackupAt: string | null;
  editsSinceBackup: number;
  snoozedUntil: string | null;
}

export function readBackupStatus(): BackupStatus {
  const s = store();
  return {
    lastBackupAt: s?.getItem(LAST_BACKUP_KEY) ?? null,
    editsSinceBackup: Number(s?.getItem(EDITS_KEY) ?? 0) || 0,
    snoozedUntil: s?.getItem(SNOOZE_KEY) ?? null,
  };
}

/** Called once per audited data change. */
export function countEdit(now = new Date()): void {
  const s = store();
  if (!s) return;
  s.setItem(EDITS_KEY, String((Number(s.getItem(EDITS_KEY)) || 0) + 1));
  if (!s.getItem(LAST_BACKUP_KEY) && !s.getItem(CLOCK_START_KEY)) s.setItem(CLOCK_START_KEY, now.toISOString());
  changed();
}

export function markBackedUp(now = new Date()): void {
  const s = store();
  if (!s) return;
  s.setItem(LAST_BACKUP_KEY, now.toISOString());
  s.setItem(EDITS_KEY, '0');
  s.removeItem(CLOCK_START_KEY);
  s.removeItem(SNOOZE_KEY);
  changed();
}

export function snoozeReminder(now = new Date(), hours = 24): void {
  store()?.setItem(SNOOZE_KEY, new Date(now.getTime() + hours * 3_600_000).toISOString());
  changed();
}

export function clearBackupStatus(): void {
  const s = store();
  if (!s) return;
  for (const k of [LAST_BACKUP_KEY, EDITS_KEY, CLOCK_START_KEY, SNOOZE_KEY]) s.removeItem(k);
  changed();
}

/** Why the amber banner shows, or null. > 7 days since the last backup OR ≥ 15 edits, unless snoozed. */
export function reminderReason(now = new Date()): string | null {
  const s = store();
  if (!s) return null;
  const { lastBackupAt, editsSinceBackup, snoozedUntil } = readBackupStatus();
  if (snoozedUntil && Date.parse(snoozedUntil) > now.getTime()) return null;
  const since = lastBackupAt ?? s.getItem(CLOCK_START_KEY);
  const days = since ? (now.getTime() - Date.parse(since)) / DAY_MS : 0;
  if (days > REMIND_AFTER_DAYS) {
    return lastBackupAt ? `Last backup was ${Math.floor(days)} days ago.` : `No backup yet, and the first edit was ${Math.floor(days)} days ago.`;
  }
  if (editsSinceBackup >= REMIND_AFTER_EDITS) {
    return `${editsSinceBackup} edits since ${lastBackupAt ? 'the last backup' : 'you started (no backup yet)'}.`;
  }
  return null;
}
