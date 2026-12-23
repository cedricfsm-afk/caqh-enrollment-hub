import { useEffect, useState, type ReactNode } from 'react';
import { FirstRun } from './app/FirstRun';
import { LockScreen } from './app/LockScreen';
import { useIdleLock } from './app/useIdleLock';
import { useAutoBackup } from './backup/useAutoBackup';
import { isPasscodeSet, isUnlocked, onLockChange } from './crypto/keyring';
import { seedPayers } from './db/payers';
import { KeepMark } from './ui/icons';
import { Workspace } from './workspace/Workspace';

type Gate = 'loading' | 'setup' | 'locked' | 'unlocked';

function Unlocked() {
  useIdleLock();
  useAutoBackup();
  return <Workspace />;
}

const GateScreen = ({ children }: { children: ReactNode }) => (
  <main className="gate-screen">
    <div className="gate-brand" aria-hidden="true"><KeepMark size={36} /><span>ProviderKeep</span></div>
    {children}
  </main>
);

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
  if (gate === 'setup') return <GateScreen><FirstRun /></GateScreen>;
  if (gate === 'locked') return <GateScreen><LockScreen /></GateScreen>;
  return <Unlocked />;
}
