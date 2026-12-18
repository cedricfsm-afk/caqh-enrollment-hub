import { useState, type FormEvent } from 'react';
import { backupFileName, exportBackup, restoreBackup } from '../backup/backup';

const RESTORE_ERRORS = {
  wrong_passphrase: 'That backup passphrase is not right.',
  corrupt: 'This file is damaged or is not a hub backup.',
  unsupported_version: 'This backup was made by a newer version of the hub.',
};

export function BackupDialog({ mode, onClose }: { mode: 'export' | 'restore'; onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'export') {
        const blob = await exportBackup(pass);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = backupFileName(new Date());
        a.click();
        URL.revokeObjectURL(a.href);
        await (await import('../db/db')).db.meta.put({ key: 'last_backup_at', value: new Date().toISOString() });
        onClose();
      } else if (file) {
        const r = await restoreBackup(file, pass);
        if (r.ok) onClose();
        else setMsg(RESTORE_ERRORS[r.error]);
      }
    } catch (err) {
      setMsg(`${mode === 'export' ? 'Backup' : 'Restore'} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="modal" role="dialog" aria-label={mode === 'export' ? 'Export backup' : 'Restore backup'} onSubmit={submit}>
      <h2>{mode === 'export' ? 'Export Encrypted Backup' : 'Restore Backup'}</h2>
      {mode === 'export'
        ? <p>Choose a backup passphrase. You will need it to restore. It can differ from your app passcode.</p>
        : <p className="warning">Restoring replaces all data in this browser with the backup.</p>}
      {mode === 'restore' && (
        <label>Backup file<input type="file" accept=".json,application/json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      )}
      <label>Backup passphrase<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {msg && <p role="alert" className="error">{msg}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" disabled={busy || pass.length < 8 || (mode === 'restore' && !file)}>
          {mode === 'export' ? 'Export' : 'Replace All and Restore'}
        </button>
      </div>
      {mode === 'export' && pass.length > 0 && pass.length < 8 && <p className="hint">Use at least 8 characters.</p>}
    </form>
  );
}
