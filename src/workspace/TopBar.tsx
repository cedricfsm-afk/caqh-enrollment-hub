import { useEffect, useRef } from 'react';
import type { Location } from '../model/types';
import { CopyButton } from '../ui/CopyButton';
import { digitsOnly } from '../model/ssn';
import { Disclosure } from '../ui/Disclosure';
import { DatabaseIcon, GearIcon, LockIcon, PlusIcon, UploadIcon } from '../ui/icons';

export const billingAddress = (l: Location): string =>
  l.billing_address_same === 'Yes'
    ? [l.service_address_1, l.service_address_2, `${l.service_city}, ${l.service_state} ${l.service_zip}`].filter(Boolean).join(', ')
    : [l.billing_address_1, `${l.billing_city}, ${l.billing_state} ${l.billing_zip}`].filter(Boolean).join(', ');

export type View = 'workspace' | 'expirations' | 'pdf' | 'sheet' | 'audit' | 'facility';

const TABS: { view: View; label: string }[] = [
  { view: 'workspace', label: 'Workspace' },
  { view: 'expirations', label: 'Expirations' },
  { view: 'pdf', label: 'PDF Forms' },
  { view: 'sheet', label: 'Excel/CSV Forms' },
  { view: 'audit', label: 'Audit Log' },
];

interface Props {
  locations: Location[];
  locationId: string;
  onLocation: (id: string) => void;
  view: View;
  /** Opens a screen; "workspace" also closes any open dialog. */
  onView: (v: View) => void;
  onImport: (files: File[]) => void;
  onSample: () => void;
  onRosterExport: () => void;
  onBackup: () => void;
  onRestore: () => void;
  onSettings: () => void;
  onLock: () => void;
  onEditLocation: () => void;
  onAddLocation: () => void;
  onFacility: () => void;
  /** A sub-view or dialog is open: the Workspace tab then reads "Back to Workspace". */
  away: boolean;
}

export function TopBar(p: Props) {
  const loc = p.locations.find((l) => l.location_id === p.locationId);
  const ref = useRef<HTMLElement>(null);
  // Dialogs open below the (pinned) top bar: publish its height for the CSS.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header className="topbar" role="banner" ref={ref}>
      <h1 className="sr-only">CAQH Enrollment Hub</h1>
      <div className="appbar">
        <span className="wordmark" aria-hidden="true">CAQH Hub</span>
        <nav className="tabs" aria-label="Screens">
          {TABS.map((t) => {
            const current = p.view === t.view && !(t.view === 'workspace' && p.away);
            const back = t.view === 'workspace' && p.away;
            return (
              <button key={t.view} type="button" className="tab" aria-current={current ? 'page' : undefined}
                aria-label={back ? 'Back to Workspace' : undefined} onClick={() => p.onView(t.view)}>
                {t.label}
              </button>
            );
          })}
        </nav>
        <div className="appbar-actions">
          <label className="button primary" title="Import CAQH PDFs">
            <UploadIcon /><span className="long">Import CAQH PDFs</span><span className="short" aria-hidden="true">Import</span>
            <input type="file" accept="application/pdf" multiple hidden
              onChange={(e) => { p.onImport([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={p.onRosterExport}>Roster Export</button>
          <Disclosure label="Data" icon={<DatabaseIcon />}>
            <button type="button" onClick={p.onBackup}>Export Encrypted Backup</button>
            <button type="button" onClick={p.onRestore}>Import Backup</button>
            <hr />
            <button type="button" onClick={p.onSample}>Load Synthetic Sample Data</button>
          </Disclosure>
          <span className="divider" aria-hidden="true" />
          <button type="button" className="icon-btn" aria-label="Settings" title="Settings" onClick={p.onSettings}><GearIcon /></button>
          <button type="button" className="icon-btn" aria-label="Lock" title="Lock" onClick={p.onLock}><LockIcon /></button>
        </div>
      </div>
      <div className="contextbar">
        <label className="loc-select">
          <span>Facility/Group Name</span>
          <select value={p.locationId} onChange={(e) => p.onLocation(e.target.value)}>
            {!p.locations.length && <option value="">No locations yet</option>}
            {p.locations.map((l) => (
              <option key={l.location_id} value={l.location_id}>{l.service_location_name || l.group_name || 'Untitled location'}</option>
            ))}
          </select>
        </label>
        <div className="seg" role="group" aria-label="Location">
          {loc && <button type="button" aria-label="Facility/Group Details" aria-pressed={p.view === 'facility'} onClick={p.onFacility}>Details</button>}
          {loc && <button type="button" aria-label="Edit location" onClick={p.onEditLocation}>Edit</button>}
          <button type="button" aria-label="+ Add Location" title="Add location" onClick={p.onAddLocation}><PlusIcon /><span>Add</span></button>
        </div>
        {loc && (
          <dl className="quick">
            <div className="quick-item"><dt>Group NPI</dt><dd><CopyButton label="Group NPI" value={loc.group_npi} /></dd></div>
            <div className="quick-item"><dt>Tax ID/EIN</dt><dd><CopyButton label="Tax ID/EIN" value={digitsOnly(loc.ein_tin)} /></dd></div>
            <div className="quick-item wide"><dt>Billing</dt><dd><CopyButton label="Billing Address" value={billingAddress(loc)} /></dd></div>
          </dl>
        )}
      </div>
    </header>
  );
}
