import { useState, type FormEvent } from 'react';
import {
  BACKUP_TABLES, FILES_PER_BACKUP, applyRestore, detectBackup, exportFiles, previewRestore, readBackup, restoreFiles,
  type BackupKind, type Payload, type RestoreMode, type RestorePreview,
} from './backup';
import { missingFiles, sizeText } from '../credentialing/documents/store';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../core/db/db';
import { markBackedUp } from '../core/db/backup-status';
import { hasSessionPasscode, sessionPasscode } from '../core/crypto/keyring';
import { Modal } from '../ui/Modal';

const RESTORE_ERRORS = {
  wrong_passphrase: 'That passphrase or recovery code is not right.',
  corrupt: 'This file is damaged or is not a ProviderKeep backup.',
  unsupported_version: 'This backup was made by a newer version of ProviderKeep.',
};

const TABLE_LABELS: Record<string, string> = {
  providers: 'Providers', locations: 'Locations', assignments: 'Assignments', enrollments: 'Enrollments',
  payers: 'Payers', audit_log: 'Audit log entries', pdf_templates: 'PDF templates', sheet_templates: 'Excel/CSV templates', logins: 'Logins', doc_files: 'Attached files',
};

/** Says when files on the list are not here, and what to do about it. */
async function stillMissing(): Promise<string> {
  const n = await missingFiles();
  return n ? `${n} attached file${n === 1 ? ' is' : 's are'} still missing here. Restore again and pick the document backups (files named “documents”).` : '';
}

export function BackupDialog({ mode, onClose }: { mode: 'export' | 'restore'; onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  /** Document backups picked along with the backup. */
  const [parts, setParts] = useState<Payload[]>([]);
  const [note, setNote] = useState('');
  const attached = useLiveQuery(async () => (await db.doc_files.toArray()).reduce((a, f) => ({ n: a.n + 1, size: a.size + f.size }), { n: 0, size: 0 }), []);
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

  const pickFiles = async (picked: File[]) => {
    setFiles(picked);
    setPreview(null);
    setPayload(null);
    setMsg('');
    const kinds = await Promise.all(picked.map(detectBackup));
    const bad = picked.filter((_, i) => kinds[i] === 'corrupt');
    setKind(bad.length ? 'corrupt' : kinds.includes('encrypted') ? 'encrypted' : kinds[0] ?? null);
    if (bad.length) setMsg(picked.length === 1 ? RESTORE_ERRORS.corrupt : `Not a ProviderKeep backup, or damaged: ${bad.map((f) => f.name).join(', ')}.`);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'export') {
        const out = await exportFiles(reuse ? sessionPasscode() ?? '' : pass);
        for (const { name, blob } of out) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = name;
          a.click();
          URL.revokeObjectURL(a.href);
        }
        markBackedUp();
        if (out.length === 1) return onClose();
        setDone(`Saved ${out.length} files. Keep them together: your records are in ${out[0].name}, and the attached documents are in the ones named “documents”. If your browser asks, allow it to download several files.`);
      } else if (files.length) {
        const read = [];
        for (const f of files) {
          const one = await readBackup(f, reuse && kind === 'encrypted' ? sessionPasscode() ?? '' : pass);
          read.push(one);
          if (!one.ok) break;
        }
        const r = read[read.length - 1];
        if (!r.ok && r.error === 'wrong_passphrase' && reuse) {
          // Older backups may use a different passphrase: ask for it.
          setUseApp(false);
          return setMsg('This backup does not use your app passcode. Enter its backup passphrase or your recovery code.');
        }
        if (!r.ok) return setMsg(RESTORE_ERRORS[r.error]);
        const payloads = read.flatMap((x) => (x.ok ? [x.payload] : []));
        const packs = payloads.filter((p) => p.part === 'documents');
        // Someone may pick the whole backup folder: the newest backup is the one to use.
        const mains = payloads.filter((p) => p.part !== 'documents').sort((a, b) => b.exported_at.localeCompare(a.exported_at));
        if (!mains.length) {
          let n = 0;
          for (const p of packs) n += await restoreFiles(p);
          return setDone(`Added ${n} attached file${n === 1 ? '' : 's'}. ${await stillMissing()}`);
        }
        setParts(packs);
        setNote([mains.length > 1 && `${mains.length} backups picked; this is the newest.`, packs.length > 0 && `Also adds the documents from ${packs.length} document backup${packs.length === 1 ? '' : 's'}.`].filter(Boolean).join(' '));
        setPayload(mains[0]);
        setPreview(await previewRestore(mains[0]));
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
    if (r.ok) for (const p of parts) await restoreFiles(p);
    setBusy(false);
    if (!r.ok) return setMsg(RESTORE_ERRORS[r.error]);
    const missing = await stillMissing();
    const added = Object.values(r.counts).reduce((a, b) => a + b, 0);
    setDone([m === 'replace' ? 'Restored. All data was replaced with the backup.' : `Merged. Added ${added} new rows; existing IDs were skipped.`, missing].filter(Boolean).join(' '));
  }

  if (done) {
    return (
      <Modal label={mode === 'export' ? 'Export backup' : 'Restore backup'} onClose={onClose}>
        <h2>{mode === 'export' ? 'Export Encrypted Backup' : 'Restore Backup'}</h2>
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
        {note && <p className="hint">{note}</p>}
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
        : <p>Pick a backup file. You will see what is in it before anything changes. If there are document backups with it (files named “documents”), pick them together.</p>}
      {mode === 'export' && !!attached?.n && <p className="hint">Includes {attached.n} attached file{attached.n === 1 ? '' : 's'} ({sizeText(attached.size)}).{attached.size > FILES_PER_BACKUP ? ' They are saved as separate files next to the backup.' : ''}</p>}
      {mode === 'restore' && (
        <label>Backup file<input type="file" multiple accept=".json,application/json" onChange={(e) => void pickFiles([...(e.target.files ?? [])])} /></label>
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
        <button type="submit" className="primary" disabled={busy || (needPass && pass.length < 8) || (mode === 'restore' && (!files.length || kind === 'corrupt' || !kind))}>
          {mode === 'export' ? 'Export' : 'Preview'}
        </button>
      </div>
      {mode === 'export' && pass.length > 0 && pass.length < 8 && <p className="hint">Use at least 8 characters.</p>}
    </Modal>
  );
}
