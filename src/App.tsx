import { useEffect, useState, type ReactNode } from 'react';
import { FinishSetup, finishLater } from './app/FinishSetup';
import { FirstRun } from './app/FirstRun';
import { LockScreen } from './app/LockScreen';
import { IdleLock } from './app/IdleLock';
import { loadUsername } from './core/db/username';
import { useAutoBackup } from './backup/useAutoBackup';
import { isPasscodeSet, isUnlocked, onLockChange, recoveryInfo } from './core/crypto/keyring';
import { seedPayers } from './core/db/payers';
import { sealExisting } from './core/db/seal-existing';
import { useShareWithHq } from './team/ShareWithHq';
import { KeepMark } from './ui/icons';
import { Workspace } from './app/Workspace';

type Gate = 'loading' | 'setup' | 'locked' | 'opening' | 'unlocked';

const GateScreen = ({ children }: { children: ReactNode }) => (
  <main className="gate-screen">
    <div className="gate-brand" aria-hidden="true"><KeepMark size={36} /><span>ProviderKeep</span></div>
    {children}
  </main>
);

function Main() {
  useAutoBackup();
  useShareWithHq();
  return <Workspace />;
}

function Unlocked() {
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
  return (
    <>
      {missing ? <GateScreen><FinishSetup {...missing} onDone={() => setMissing(null)} /></GateScreen> : <Main />}
      <IdleLock />
    </>
  );
}

/** Needs the key, so it runs after each unlock and before any screen reads data. */
async function prepare(): Promise<void> {
  // When this fails nothing has changed and the records still open. EncryptionNotice says so and offers another try.
  await sealExisting().catch(() => 0);
  await seedPayers();
}

export function App() {
  const [gate, setGate] = useState<Gate>('loading');

  useEffect(() => {
    let alive = true;
    void (async () => {
      const set = await isPasscodeSet();
      if (alive) setGate(isUnlocked() ? 'opening' : set ? 'locked' : 'setup');
    })();
    // A passcode change also reports "unlocked"; the open screen stays then.
    const off = onLockChange((u) => setGate((g) => (!u ? 'locked' : g === 'unlocked' ? g : 'opening')));
    return () => {
      alive = false;
      off();
    };
  }, []);

  useEffect(() => {
    if (gate !== 'opening') return;
    void prepare().catch(() => undefined).then(() => setGate((g) => (g === 'opening' ? 'unlocked' : g)));
  }, [gate]);

  if (gate === 'loading') return null;
  if (gate === 'opening') return <GateScreen><p role="status">Opening your data…</p></GateScreen>;
  if (gate === 'setup') return <GateScreen><FirstRun /></GateScreen>;
  if (gate === 'locked') return <GateScreen><LockScreen /></GateScreen>;
  return <Unlocked />;
}
