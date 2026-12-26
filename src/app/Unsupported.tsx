import { isPhone, keepsData } from '../ui/device';

const why = () => (isPhone()
  ? 'ProviderKeep is made for a computer. A phone or tablet can erase saved records, and most screens do not fit.'
  : 'This browser can erase saved records. Safari may do it after 7 days without use.');

/** Before setup, so nobody starts saving records where they can disappear. */
export function UnsupportedGate({ onAnyway }: { onAnyway: () => void }) {
  return (
    <section className="gate">
      <h1>{isPhone() ? 'Open ProviderKeep on a computer' : 'Open ProviderKeep in Chrome or Edge'}</h1>
      <p>{why()}</p>
      <p>Use Chrome or Edge on a Mac or Windows computer, at this same address.</p>
      <button type="button" className="link" onClick={onAnyway}>Continue here just to look around</button>
    </section>
  );
}

/** For people who already have records here. Never keeps them out. */
export function UnsupportedNotice({ onBackup }: { onBackup: () => void }) {
  if (keepsData()) return null;
  return (
    <div className="notice backup-banner" role="alert" aria-label="Browser warning">
      <span><b>Your records may not last here.</b> {why()} Save a backup, then restore it in Chrome or Edge on a computer.</span>
      <button type="button" className="primary" onClick={onBackup}>Save a backup</button>
    </div>
  );
}
