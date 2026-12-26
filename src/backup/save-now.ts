import { hasSessionPasscode, sessionPasscode } from '../core/crypto/keyring';
import { markBackedUp } from '../core/db/backup-status';
import { downloadBlob } from '../ui/download';
import { exportFiles } from './backup';

/** Saves an encrypted backup with the app passcode, for when no screen works. Null while locked. */
export const backupNow = (): (() => Promise<void>) | null => (hasSessionPasscode()
  ? async () => {
    for (const { name, blob } of await exportFiles(sessionPasscode() ?? '')) downloadBlob(blob, name);
    markBackedUp();
  }
  : null);
