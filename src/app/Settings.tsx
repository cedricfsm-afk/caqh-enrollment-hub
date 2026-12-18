import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { APP_VERSION } from '../version';
import { requestPersistence } from './storage';

export function Settings({ onClose }: { onClose: () => void }) {
  const persisted = useLiveQuery(async () => (await db.meta.get('persisted'))?.value as boolean | undefined, []);
  return (
    <div className="modal" role="dialog" aria-label="Settings">
      <h2>Settings</h2>
      <p>Version {APP_VERSION}</p>
      {persisted === true && <p>Storage: persistent. Chrome will not clear this data on its own.</p>}
      {persisted === false && (
        <p className="warning">
          Storage: not persistent. Chrome may clear this data if the disk fills up. Install the app and export backups regularly.{' '}
          <button type="button" onClick={() => void requestPersistence()}>Ask again</button>
        </p>
      )}
      <button type="button" onClick={onClose}>Close</button>
    </div>
  );
}
