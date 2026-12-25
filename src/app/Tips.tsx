import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../core/db/db';
import { browserName, isMac, isWindows } from '../ui/device';

/** `filevault` is the disk encryption tip on every system: the id is saved when someone dismisses it. */
const tips = () => [
  { id: 'install', text: `In ${browserName() === 'Edge' ? 'Edge, use the App available icon' : 'Chrome, use the Install app icon'} in the address bar so ProviderKeep opens from your ${isMac() ? 'Dock' : isWindows() ? 'Start menu or taskbar' : 'apps'} and keeps its data safe.` },
  { id: 'filevault', text: isMac() ? 'Turn on FileVault (System Settings → Privacy & Security) so the data on this Mac is encrypted at rest.'
    : isWindows() ? 'Turn on Device encryption (Settings → Privacy & security) so the data on this PC is encrypted at rest. If it isn’t listed there, Windows Pro has BitLocker instead.'
      : 'Turn on disk encryption so the data on this computer is encrypted at rest.' },
];

export function Tips() {
  const dismissed = useLiveQuery(async () => ((await db.meta.get('tips_dismissed'))?.value as string[]) ?? [], []);
  if (!dismissed) return null;
  // One tip at a time: the next shows once this one is dismissed.
  const t = tips().find((x) => !dismissed.includes(x.id));
  if (!t) return null;
  return (
    <aside className="notice tip" aria-label="Tips">
      <span><b>Tip.</b> {t.text}</span>
      <button type="button" onClick={() => void db.meta.put({ key: 'tips_dismissed', value: [...dismissed, t.id] })}>Dismiss</button>
    </aside>
  );
}
