import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { useIdleLock } from '../app/useIdleLock';
import { fmtDate, isoDate, todayIso } from '../core/model/dates';
import { daysUntil } from '../credentialing/readiness/engine';
import { GearIcon, KeepMark, LockIcon } from '../ui/icons';
import { SkipLink } from '../ui/SkipLink';
import { useTopbarHeight } from '../ui/topbar-height';
import { confirmDiscard } from '../ui/unsaved';
import { LAST_BACKUP } from './backup';
import { CustomersView } from './CustomersView';
import { hq } from './db';
import { HqBackupDialog } from './HqBackupDialog';
import { HqLock, HqSetup } from './HqGate';
import { HqSettings } from './HqSettings';
import { TeamView } from './TeamView';
import { isHqOpen, isHqSetUp, lockHq, onHqLockChange } from './vault';

type Tab = 'team' | 'customers';
const TABS: { id: Tab; label: string }[] = [{ id: 'team', label: 'My Team' }, { id: 'customers', label: 'Customers' }];
const tabNow = (): Tab => (window.location.hash === '#customers' ? 'customers' : 'team');
const BACKUP_DAYS = 7;

/** The tab lives in the address, so the browser's Back and Forward work. */
function useTab(): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState(tabNow);
  useEffect(() => {
    const on = () => {
      if (tabNow() === tab) return;
      if (confirmDiscard()) setTab(tabNow());
      else window.history.pushState(null, '', `#${tab}`);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [tab]);
  return [tab, (t) => { window.location.hash = t; }];
}

function Hq() {
  useIdleLock(undefined, lockHq);
  const [tab, setTab] = useTab();
  const [dialog, setDialog] = useState<null | 'backup' | 'settings'>(null);
  const bar = useRef<HTMLElement>(null);
  useTopbarHeight(bar);
  const backup = useLiveQuery(async () => ({
    last: ((await hq.meta.get(LAST_BACKUP))?.value as string | undefined) ?? '',
    any: (await hq.members.count()) + (await hq.customers.count()) > 0,
  }), []);
  const last = backup?.last ? isoDate(new Date(backup.last)) : '';
  const remind = !!backup?.any && (!last || -daysUntil(last, todayIso()) > BACKUP_DAYS);
  const open = (d: 'backup' | 'settings') => { if (confirmDiscard()) setDialog(d); };

  return (
    <div className="workspace" data-testid="hq">
      <header className="topbar" role="banner" ref={bar}>
        <SkipLink />
        <h1 className="sr-only">ProviderKeep HQ</h1>
        <div className="appbar">
          <span className="wordmark" aria-hidden="true"><KeepMark /><span>ProviderKeep HQ</span></span>
          <nav className="tabs" aria-label="Screens">
            {TABS.map((t) => <button key={t.id} type="button" className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>{t.label}</button>)}
          </nav>
          <div className="appbar-actions">
            <button type="button" onClick={() => open('backup')}>Backup</button>
            <button type="button" className="icon-btn" aria-label="Settings" title="Settings" onClick={() => open('settings')}><GearIcon /></button>
            <button type="button" className="icon-btn" aria-label="Lock" title="Lock" onClick={() => { if (confirmDiscard()) lockHq(); }}><LockIcon /></button>
          </div>
        </div>
      </header>
      {remind && (
        <div className="notices">
          <div className="notice backup-banner" role="status" aria-label="Backup reminder">
            <span><b>Time to back up HQ.</b> {last ? `The last backup was ${fmtDate(last)}.` : 'Your team and customer list are only in this browser.'}</span>
            <button type="button" className="primary" onClick={() => open('backup')}>Back up</button>
          </div>
        </div>
      )}
      <main className="view">{tab === 'team' ? <TeamView /> : <CustomersView />}</main>
      {dialog === 'backup' && <HqBackupDialog last={last} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <HqSettings onClose={() => setDialog(null)} />}
    </div>
  );
}

export function HqApp() {
  const [gate, setGate] = useState<'loading' | 'setup' | 'locked' | 'open'>('loading');
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const next = isHqOpen() ? 'open' : (await isHqSetUp()) ? 'locked' : 'setup';
      if (alive) setGate(next);
    };
    void check();
    const off = onHqLockChange(() => void check());
    return () => { alive = false; off(); };
  }, []);
  if (gate === 'loading') return null;
  if (gate === 'open') return <Hq />;
  return (
    <main className="gate-screen">
      <div className="gate-brand" aria-hidden="true"><KeepMark size={36} /><span>ProviderKeep HQ</span></div>
      {gate === 'setup' ? <HqSetup /> : <HqLock />}
    </main>
  );
}
