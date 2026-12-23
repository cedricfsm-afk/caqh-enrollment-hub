import { useEffect, useState, type ReactNode } from 'react';
import { FinishSetup, finishLater } from './app/FinishSetup';
import { FirstRun } from './app/FirstRun';
import { LockScreen } from './app/LockScreen';
import { useIdleLock } from './app/useIdleLock';
import { loadUsername } from './app/username';
import { useAutoBackup } from './backup/useAutoBackup';
import { isPasscodeSet, isUnlocked, onLockChange, recoveryInfo } from './crypto/keyring';
import { seedPayers } from './db/payers';
import { KeepMark } from './ui/icons';
import { Workspace } from './workspace/Workspace';

type Gate = 'loading' | 'setup' | 'locked' | 'unlocked';

const GateScreen = ({ children }: { children: ReactNode }) => (
  <main className="gate-screen">
    <div className="gate-brand" aria-hidden="true"><KeepMark size={36} /><span>ProviderKeep</span></div>
    {children}
  </main>
);

function Main() {
  useAutoBackup();
  return <Workspace />;
}

function Unlocked() {
  useIdleLock();
  /** What setup still lacks. Undefined while loading, null when nothing. */
  const [missing, setMissing] = useState<{ name: string; needsCode: boolean } | null>();
  useEffect(() => {
    let alive = true;
    void Promise.all([loadUsername(), recoveryInfo()]).then(([name, info]) => {
      if (alive) setMissing((name && info) || finishLater() ? null : { name, needsCode: !info });
    });
    return () => { alive = false; };
  }, []);
  if (missing === undefined) return null;
  return missing ? <GateScreen><FinishSetup {...missing} onDone={() => setMissing(null)} /></GateScreen> : <Main />;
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
  if (gate === 'setup') return <GateScreen><FirstRun /></GateScreen>;
  if (gate === 'locked') return <GateScreen><LockScreen /></GateScreen>;
  return <Unlocked />;
}
