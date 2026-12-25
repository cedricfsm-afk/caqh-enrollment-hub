import { useState } from 'react';
import { fmtDate } from '../core/model/dates';
import { Modal } from '../ui/Modal';
import { downloadText } from '../ui/download';
import { LAST_BACKUP, hqBackupName, makeHqBackup } from './backup';
import { hq } from './db';
import { HqRestore } from './HqRestore';

export function HqBackupDialog({ last, onClose }: { last: string; onClose: () => void }) {
  const [note, setNote] = useState('');
  const save = async () => {
    try {
      const name = hqBackupName();
      downloadText(await makeHqBackup(), name, 'application/json');
      await hq.meta.put({ key: LAST_BACKUP, value: new Date().toISOString() });
      setNote(`Saved ${name}.`);
    } catch (err) {
      setNote(`Backup failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  return (
    <Modal label="HQ backup" onClose={onClose}>
      <h2>HQ Backup</h2>
      <p>Saves your team list, their last files and your customers in one locked file. It opens with your HQ passcode or recovery code. Your providers have their own backup, in the app.</p>
      <div className="row-actions start">
        <button type="button" className="primary" onClick={() => void save()}>Save HQ Backup</button>
        <span className="hint" role="status">{note || (last ? `Last backup ${fmtDate(last)}` : 'No backup yet')}</span>
      </div>
      <details>
        <summary>Restore a backup</summary>
        <HqRestore replaces />
      </details>
      <div className="row-actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
