import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { clearAllData } from '../backup/backup';
import { HqShareSetting } from '../team/ShareWithHq';
import { AccountSettings } from './AccountSettings';
import { db } from '../core/db/db';
import { browserName } from '../ui/device';
import { APP_VERSION } from '../version';
import { useReadable } from './EncryptionNotice';
import { setSetupCard } from './SetupCard';
import { requestPersistence } from './storage';
import { Modal } from '../ui/Modal';

export function Settings({ onClose, onHelp, onTerms, onSample }: { onClose: () => void; onHelp: () => void; onTerms: () => void; /** Adds made-up records. */ onSample?: () => void }) {
  const [confirm, setConfirm] = useState('');
  const [clearing, setClearing] = useState(false);
  const wipe = async () => {
    setClearing(true);
    await clearAllData();
    window.location.reload();
  };
  const [readable] = useReadable();
  const persisted = useLiveQuery(async () => (await db.meta.get('persisted'))?.value as boolean | undefined, []);
  return (
    <Modal label="Settings" onClose={onClose}>
      <h2>Settings</h2>
      <AccountSettings />
      <p>Version {APP_VERSION}</p>
      {readable === 0 && <p>Encryption: on. Providers, clinics, enrollments, logins, forms and the Audit Log are encrypted on this computer and open only with your passcode or recovery code.</p>}
      <div className="setting-row">
        <p>Common questions, and a report to send when something goes wrong.</p>
        <button type="button" onClick={onHelp}>Help and Report a Problem</button>
      </div>
      <div className="setting-row">
        <p>What stays on your computer, and what you agreed to.</p>
        <button type="button" onClick={onTerms}>Terms and Privacy</button>
      </div>
      <HqShareSetting />
      {persisted === true && <p>Storage: persistent. {browserName()} will not clear this data on its own.</p>}
      {persisted === false && (
        <div className="setting-row">
          <p className="warning">Storage: not persistent. {browserName()} may clear this data if the disk fills up. Install the app and export backups regularly.</p>
          <button type="button" onClick={() => void requestPersistence()}>Ask again</button>
        </div>
      )}
      <div className="setting-row">
        <p>The Get started steps on Provider Info.</p>
        <button type="button" onClick={() => void setSetupCard('open').then(onClose)}>Show setup steps</button>
      </div>
      {onSample && (
        <div className="setting-row">
          <p>Made-up records to practice with. They are added next to your own, so use this in an empty app.</p>
          <button type="button" onClick={onSample}>Load Synthetic Sample Data</button>
        </div>
      )}
      <fieldset className="clear-all">
        <legend>Clear All Data</legend>
        <p className="warning">
          Deletes everything in this browser: providers, locations, assignments, enrollments, logins, audit log, PDF templates
          and your username, passcode and recovery code. The 14 payers come back on restart. Export a backup first.
        </p>
        <label>Type DELETE to confirm<input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
        <button type="button" className="danger" disabled={confirm !== 'DELETE' || clearing} onClick={() => void wipe()}>Clear All Data</button>
      </fieldset>
      <button type="button" onClick={onClose}>Close</button>
    </Modal>
  );
}
