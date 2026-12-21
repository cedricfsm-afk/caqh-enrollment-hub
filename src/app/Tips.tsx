import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';

const TIPS = [
  { id: 'install', text: 'Tip: In Chrome, use the Install app icon in the address bar so the hub opens from your Dock and keeps its data safe.' },
  { id: 'filevault', text: 'Tip: Turn on FileVault (System Settings → Privacy & Security) so the data on this Mac is encrypted at rest.' },
];

export function Tips() {
  const dismissed = useLiveQuery(async () => ((await db.meta.get('tips_dismissed'))?.value as string[]) ?? [], []);
  if (!dismissed) return null;
  const show = TIPS.filter((t) => !dismissed.includes(t.id));
  if (!show.length) return null;
  return (
    <aside className="tips" aria-label="Tips">
      {show.map((t) => (
        <div key={t.id} className="tip">
          <span>{t.text}</span>
          <button type="button" onClick={() => void db.meta.put({ key: 'tips_dismissed', value: [...dismissed, t.id] })}>Dismiss</button>
        </div>
      ))}
    </aside>
  );
}
