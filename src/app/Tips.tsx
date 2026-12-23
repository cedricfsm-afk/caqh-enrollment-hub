import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';

const TIPS = [
  { id: 'install', text: 'In Chrome, use the Install app icon in the address bar so ProviderKeep opens from your Dock and keeps its data safe.' },
  { id: 'filevault', text: 'Turn on FileVault (System Settings → Privacy & Security) so the data on this Mac is encrypted at rest.' },
];

export function Tips() {
  const dismissed = useLiveQuery(async () => ((await db.meta.get('tips_dismissed'))?.value as string[]) ?? [], []);
  if (!dismissed) return null;
  // One tip at a time: the next shows once this one is dismissed.
  const t = TIPS.find((x) => !dismissed.includes(x.id));
  if (!t) return null;
  return (
    <aside className="notice tip" aria-label="Tips">
      <span><b>Tip.</b> {t.text}</span>
      <button type="button" onClick={() => void db.meta.put({ key: 'tips_dismissed', value: [...dismissed, t.id] })}>Dismiss</button>
    </aside>
  );
}
