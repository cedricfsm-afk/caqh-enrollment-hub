import { useState, type FormEvent } from 'react';
import {
  BACKUP_TABLES, applyRestore, backupFileName, detectBackup, exportBackup, previewRestore, readBackup,
  type BackupKind, type Payload, type RestoreMode, type RestorePreview,
} from '../backup/backup';
import { markBackedUp } from '../backup/status';
import { hasSessionPasscode, sessionPasscode } from '../crypto/keyring';
import { Modal } from '../ui/Modal';

const RESTORE_ERRORS = {
  wrong_passphrase: 'That passphrase or recovery code is not right.',
  corrupt: 'This file is damaged or is not a ProviderKeep backup.',
  unsupported_version: 'This backup was made by a newer version of ProviderKeep.',
};

const TABLE_LABELS: Record<string, string> = {
  providers: 'Providers', locations: 'Locations', assignments: 'Assignments', enrollments: 'Enrollments',
  payers: 'Payers', audit_log: 'Audit log entries', pdf_templates: 'PDF templates', sheet_templates: 'Excel/CSV templates', logins: 'Logins',
};

export function BackupDialog({ mode, onClose }: { mode: 'export' | 'restore'; onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<BackupKind | null>(null);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  // Reuse the app passcode (held in memory for this session only) unless the user picks a separate one.
  const canReuse = hasSessionPasscode();
  const [useApp, setUseApp] = useState(canReuse);
  const reuse = canReuse && useApp;

  const pickFile = async (f: File | null) => {
    setFile(f);
    setPreview(null);
    setPayload(null);
    setMsg('');
    const k = f ? await detectBackup(f) : null;
    setKind(k);
    if (k === 'corrupt') setMsg(RESTORE_ERRORS.corrupt);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'export') {
        const blob = await exportBackup(reuse ? sessionPasscode() ?? '' : pass);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = backupFileName(new Date());
        a.click();
        URL.revokeObjectURL(a.href);
        markBackedUp();
        onClose();
      } else if (file) {
        const r = await readBackup(file, reuse && kind === 'encrypted' ? sessionPasscode() ?? '' : pass);
        if (!r.ok && r.error === 'wrong_passphrase' && reuse) {
          // Older backups may use a different passphrase: ask for it.
          setUseApp(false);
          return setMsg('This backup does not use your app passcode. Enter its backup passphrase or your recovery code.');
        }
        if (!r.ok) return setMsg(RESTORE_ERRORS[r.error]);
        setPayload(r.payload);
        setPreview(await previewRestore(r.payload));
      }
    } catch (err) {
      setMsg(`${mode === 'export' ? 'Backup' : 'Restore'} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function restore(m: RestoreMode) {
    if (!payload) return;
    setBusy(true);
    const r = await applyRestore(payload, m);
    setBusy(false);
    if (!r.ok) return setMsg(RESTORE_ERRORS[r.error]);
    const added = Object.values(r.counts).reduce((a, b) => a + b, 0);
    setDone(m === 'replace' ? 'Restored. All data was replaced with the backup.' : `Merged. Added ${added} new rows; existing IDs were skipped.`);
  }

  if (done) {
    return (
      <Modal label="Restore backup" onClose={onClose}>
        <h2>Restore Backup</h2>
        <p role="status">{done}</p>
        <button type="button" onClick={onClose}>Close</button>
      </Modal>
    );
  }

  if (preview) {
    return (
      <Modal label="Restore preview" onClose={onClose} className="wide">
        <h2>Restore Preview</h2>
        <p className="hint">
          {kind === 'encrypted' ? 'Encrypted backup' : 'Plain (unencrypted) JSON backup'}
          {preview.exported_at && `, made ${new Date(preview.exported_at).toLocaleString()}`}
          {preview.app_version && ` by version ${preview.app_version}`}.
        </p>
        <table className="restore-preview">
          <thead><tr><th>Data</th><th>In backup</th><th>Here now</th><th>Same ID in both</th><th>Merge adds</th></tr></thead>
          <tbody>
            {BACKUP_TABLES.map((t) => (
              <tr key={t}>
                <td>{TABLE_LABELS[t]}</td><td>{preview.incoming[t]}</td><td>{preview.current[t]}</td>
                <td>{preview.existing[t]}</td><td>{preview.incoming[t] - preview.existing[t]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p><b>Replace All</b> wipes the data here and loads the backup. <b>Merge / Skip Existing IDs</b> keeps everything here and adds only records whose ID is new.</p>
        {msg && <p role="alert" className="error">{msg}</p>}
        <div className="row-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => void restore('merge')}>Merge / Skip Existing IDs</button>
          <button type="button" className="danger" disabled={busy} onClick={() => void restore('replace')}>Replace All</button>
        </div>
      </Modal>
    );
  }

  const askPass = mode === 'export' || kind === 'encrypted';
  const needPass = askPass && !reuse;
  return (
    <Modal label={mode === 'export' ? 'Export backup' : 'Restore backup'} onClose={onClose} onSubmit={submit}>
      <h2>{mode === 'export' ? 'Export Encrypted Backup' : 'Restore Backup'}</h2>
      {mode === 'export'
        ? <p>{reuse ? 'The backup is encrypted with your app passcode. You need it, or your recovery code, to restore.' : 'Choose a backup passphrase. You need it, or your recovery code, to restore. It can differ from your app passcode.'}</p>
        : <p>Pick a backup file. You will see what is in it before anything changes.</p>}
      {mode === 'restore' && (
        <label>Backup file<input type="file" accept=".json,application/json" onChange={(e) => void pickFile(e.target.files?.[0] ?? null)} /></label>
      )}
      {mode === 'restore' && kind === 'encrypted' && <p className="hint">{reuse ? 'Encrypted backup: your app passcode will be tried.' : 'Encrypted backup: enter its passphrase or your recovery code.'}</p>}
      {askPass && canReuse && (
        <label className="inline">
          <input type="checkbox" checked={useApp} onChange={(e) => { setUseApp(e.target.checked); setMsg(''); }} />
          {mode === 'export' ? ' Use my app passcode for this backup' : ' Try my app passcode'}
        </label>
      )}
      {mode === 'restore' && kind === 'plain' && <p className="warning">Plain JSON backup (not encrypted). No passphrase needed.</p>}
      {needPass && <label>Backup passphrase<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>}
      {msg && <p role="alert" className="error">{msg}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || (needPass && pass.length < 8) || (mode === 'restore' && (!file || kind === 'corrupt' || !kind))}>
          {mode === 'export' ? 'Export' : 'Preview'}
        </button>
      </div>
      {mode === 'export' && pass.length > 0 && pass.length < 8 && <p className="hint">Use at least 8 characters.</p>}
    </Modal>
  );
}
