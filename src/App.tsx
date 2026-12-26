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
import { keepsData } from './ui/device';
import { KeepMark } from './ui/icons';
import { UnsupportedGate } from './app/Unsupported';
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
  /** Set up here although this browser may erase records. */
  const [anyway, setAnyway] = useState(false);
  /** The browser can refuse the database, e.g. in a private window. Thrown while drawing, so the error screen shows. */
  const [broken, setBroken] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const set = await isPasscodeSet();
      if (alive) setGate(isUnlocked() ? 'opening' : set ? 'locked' : 'setup');
    })().catch((e: unknown) => { if (alive) setBroken(e ?? new Error('database')); });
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

  if (broken) throw broken;
  if (gate === 'loading') return null;
  if (gate === 'opening') return <GateScreen><p role="status">Opening your data…</p></GateScreen>;
  if (gate === 'setup' && !anyway && !keepsData()) return <GateScreen><UnsupportedGate onAnyway={() => setAnyway(true)} /></GateScreen>;
  if (gate === 'setup') return <GateScreen><FirstRun /></GateScreen>;
  if (gate === 'locked') return <GateScreen><LockScreen /></GateScreen>;
  return <Unlocked />;
}
