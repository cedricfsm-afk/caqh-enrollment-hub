import { useEffect, useState } from 'react';
import { FirstRun } from './app/FirstRun';
import { LockScreen } from './app/LockScreen';
import { useIdleLock } from './app/useIdleLock';
import { useAutoBackup } from './backup/useAutoBackup';
import { isPasscodeSet, isUnlocked, onLockChange } from './crypto/keyring';
import { seedPayers } from './db/payers';
import { Workspace } from './workspace/Workspace';

type Gate = 'loading' | 'setup' | 'locked' | 'unlocked';

function Unlocked() {
  useIdleLock();
  useAutoBackup();
  return <Workspace />;
}

export function App() {
  const [gate, setGate] = useState<Gate>('loading');

  useEffect(() => {
    let alive = true;
    void (async () => {
      await seedPayers();
      const set = await isPasscodeSet();
      if (alive) setGate(isUnlocked() ? 'unlocked' : set ? 'locked' : 'setup');
    })();
    const off = onLockChange((u) => setGate(u ? 'unlocked' : 'locked'));
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (gate === 'loading') return null;
  if (gate === 'setup') return <main><FirstRun /></main>;
  if (gate === 'locked') return <main><LockScreen /></main>;
  return <Unlocked />;
}
