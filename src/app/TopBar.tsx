import { useRef } from 'react';
import { useUsername } from '../core/db/username';
import { isTerminated, type Location } from '../core/model/types';
import type { View } from './places';
import { CopyButton } from '../ui/CopyButton';
import { digitsOnly } from '../core/model/ssn';
import { SkipLink } from '../ui/SkipLink';
import { useTopbarHeight } from '../ui/topbar-height';
import { Disclosure } from '../ui/Disclosure';
import { BackIcon, DatabaseIcon, ForwardIcon, GearIcon, KeepMark, LockIcon, PlusIcon, UploadIcon } from '../ui/icons';

export const billingAddress = (l: Location): string =>
  l.billing_address_same === 'Yes'
    ? [l.service_address_1, l.service_address_2, `${l.service_city}, ${l.service_state} ${l.service_zip}`].filter(Boolean).join(', ')
    : [l.billing_address_1, `${l.billing_city}, ${l.billing_state} ${l.billing_zip}`].filter(Boolean).join(', ');

export const TABS: { view: View; label: string }[] = [
  { view: 'today', label: 'Today' },
  { view: 'facility', label: 'Facility Info' },
  { view: 'workspace', label: 'Provider Info' },
  { view: 'logins', label: 'Logins' },
  { view: 'expirations', label: 'Expirations' },
  { view: 'payers', label: 'Payers' },
  { view: 'forms', label: 'Forms & Exports' },
];

const option = (l: Location) => <option key={l.location_id} value={l.location_id}>{l.service_location_name || l.group_name || 'Untitled location'}</option>;

interface Props {
  locations: Location[];
  locationId: string;
  onLocation: (id: string) => void;
  view: View;
  /** Things to do now, shown on the Today tab. */
  todayCount?: number;
  /** Opens a screen and closes any open dialog. */
  onView: (v: View) => void;
  /** What Back and Forward lead to, in words. Undefined when there is nowhere to go. */
  backTo?: string;
  forwardTo?: string;
  onImportPdfs: () => void;
  onImportProviders: () => void;
  onImportLocations: () => void;
  onImportEnrollments: () => void;
  onImportPayers: () => void;
  onSample: () => void;
  onBackup: () => void;
  onAutoBackup: () => void;
  onRestore: () => void;
  onSendStatus: () => void;
  onSettings: () => void;
  onLock: () => void;
  onEditLocation: () => void;
  onAddLocation: () => void;
}

export function TopBar(p: Props) {
  const loc = p.locations.find((l) => l.location_id === p.locationId);
  const username = useUsername();
  const ref = useRef<HTMLElement>(null);
  useTopbarHeight(ref);
  return (
    <header className="topbar" role="banner" ref={ref}>
      <SkipLink />
      <h1 className="sr-only">ProviderKeep</h1>
      <div className="appbar">
        <span className="wordmark" aria-hidden="true"><KeepMark /><span>ProviderKeep</span></span>
        <div className="trail" role="group" aria-label="Back and forward">
          <button type="button" className="back" disabled={!p.backTo} title={p.backTo} aria-label={p.backTo ?? 'Back'} onClick={() => window.history.back()}><BackIcon /><span>Back</span></button>
          <button type="button" className="icon-btn" disabled={!p.forwardTo} title={p.forwardTo} aria-label={p.forwardTo ?? 'Forward'} onClick={() => window.history.forward()}><ForwardIcon /></button>
        </div>
        <nav className="tabs" aria-label="Screens">
          {TABS.map((t) => (
            <button key={t.view} type="button" className="tab" aria-current={p.view === t.view ? 'page' : undefined}
              onClick={() => p.onView(t.view)}>{t.label}{t.view === 'today' && !!p.todayCount && <span className="tab-count" aria-label={`${p.todayCount} to do`}>{p.todayCount}</span>}</button>
          ))}
        </nav>
        <div className="appbar-actions">
          <Disclosure label="Import" icon={<UploadIcon />} className="primary-menu">
            <button type="button" onClick={p.onImportPdfs}>
              <span className="menu-item"><b>CAQH PDFs</b><span>One PDF per provider. CAQH is now DataSpring</span></span>
            </button>
            <button type="button" onClick={p.onImportProviders}>
              <span className="menu-item"><b>Providers Without CAQH</b><span>Excel, CSV or a pasted list</span></span>
            </button>
            <button type="button" onClick={p.onImportLocations}>
              <span className="menu-item"><b>Groups and Facilities</b><span>Excel, CSV, W-9 PDFs or a pasted list</span></span>
            </button>
            <button type="button" onClick={p.onImportEnrollments}>
              <span className="menu-item"><b>Existing Enrollments</b><span>Excel, CSV or a pasted table</span></span>
            </button>
            <button type="button" onClick={p.onImportPayers}>
              <span className="menu-item"><b>Payers</b><span>Add many at once</span></span>
            </button>
          </Disclosure>
          <Disclosure label="Data" icon={<DatabaseIcon />} className={p.view === 'audit' ? 'menu-current' : ''}>
            <span className="menu-head">History</span>
            <button type="button" aria-current={p.view === 'audit' ? 'page' : undefined} onClick={() => p.onView('audit')}>Audit Log</button>
            <hr />
            <span className="menu-head">Backup</span>
            <button type="button" onClick={p.onAutoBackup}>Automatic Backups</button>
            <button type="button" onClick={p.onBackup}>Export Encrypted Backup</button>
            <button type="button" onClick={p.onRestore}>Restore Backup</button>
            <hr />
            <span className="menu-head">Team</span>
            <button type="button" onClick={p.onSendStatus}>Send Status to HQ</button>
            <hr />
            <span className="menu-head">Testing</span>
            <button type="button" onClick={p.onSample}>Load Synthetic Sample Data</button>
          </Disclosure>
          <span className="divider" aria-hidden="true" />
          {username && <span className="username" title={username}>{username}</span>}
          <button type="button" className="icon-btn" aria-label="Settings" title="Settings" onClick={p.onSettings}><GearIcon /></button>
          <button type="button" className="icon-btn" aria-label="Lock" title="Lock" onClick={p.onLock}><LockIcon /></button>
        </div>
      </div>
      {(p.view === 'workspace' || p.view === 'facility') && (
        <div className="contextbar">
          <label className="loc-select">
            <span>Facility/Group Name</span>
            <select value={p.locationId} onChange={(e) => p.onLocation(e.target.value)}>
              {!p.locations.length && <option value="">No locations yet</option>}
              {p.locations.filter((l) => !isTerminated(l)).map(option)}
              {p.locations.some(isTerminated) && <optgroup label="Terminated">{p.locations.filter(isTerminated).map(option)}</optgroup>}
            </select>
          </label>
          <div className="seg" role="group" aria-label="Location">
            {loc && <button type="button" aria-label="Edit location" onClick={p.onEditLocation}>Edit</button>}
            <button type="button" aria-label="Add Location" title="Add location" onClick={p.onAddLocation}><PlusIcon /><span>Add</span></button>
          </div>
          {loc && (
            <dl className="quick">
              <div className="quick-item"><dt>Group NPI</dt><dd><CopyButton label="Group NPI" value={loc.group_npi} /></dd></div>
              <div className="quick-item"><dt>Tax ID/EIN</dt><dd><CopyButton label="Tax ID/EIN" value={digitsOnly(loc.ein_tin)} /></dd></div>
              <div className="quick-item wide"><dt>Billing</dt><dd><CopyButton label="Billing Address" value={billingAddress(loc)} /></dd></div>
            </dl>
          )}
        </div>
      )}
    </header>
  );
}
