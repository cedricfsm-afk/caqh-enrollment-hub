import { useEffect, useState } from 'react';
import { countReadable, sealExisting } from '../core/db/seal-existing';

/** How many saved records are not encrypted yet. Null while counting. */
export function useReadable(): [number | null, () => Promise<void>] {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void countReadable().then((n) => { if (alive) setLeft(n); }, () => undefined);
    return () => { alive = false; };
  }, []);
  const retry = async () => {
    await sealExisting().catch(() => undefined);
    setLeft(await countReadable());
  };
  return [left, retry];
}

/** Shows only when encrypting the older records at unlock did not work. */
export function EncryptionNotice() {
  const [left, retry] = useReadable();
  const [busy, setBusy] = useState(false);
  if (!left) return null;
  return (
    <div className="notice backup-banner" role="alert" aria-label="Encryption problem">
      <span><b>{left} saved {left === 1 ? 'record is' : 'records are'} not encrypted yet.</b> Nothing is lost and you can keep working. Close other ProviderKeep tabs, then try again.</span>
      <button type="button" className="primary" disabled={busy} onClick={() => { setBusy(true); void retry().finally(() => setBusy(false)); }}>{busy ? 'Encrypting…' : 'Try again'}</button>
    </div>
  );
}
