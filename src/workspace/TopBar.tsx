import { useEffect, useRef } from 'react';
import type { Location } from '../model/types';
import { CopyButton } from '../ui/CopyButton';
import { digitsOnly } from '../model/ssn';

export const billingAddress = (l: Location): string =>
  l.billing_address_same === 'Yes'
    ? [l.service_address_1, l.service_address_2, `${l.service_city}, ${l.service_state} ${l.service_zip}`].filter(Boolean).join(', ')
    : [l.billing_address_1, `${l.billing_city}, ${l.billing_state} ${l.billing_zip}`].filter(Boolean).join(', ');

interface Props {
  locations: Location[];
  locationId: string;
  onLocation: (id: string) => void;
  onImport: (files: File[]) => void;
  onSample: () => void;
  onRosterExport: () => void;
  onExpirations: () => void;
  onPdfForms: () => void;
  onSheetForms: () => void;
  onAuditLog: () => void;
  onBackup: () => void;
  onRestore: () => void;
  onSettings: () => void;
  onLock: () => void;
  onEditLocation: () => void;
  onAddLocation: () => void;
  onFacility: () => void;
  /** Shows the pinned "← Back to Workspace" button (a sub-view or dialog is open). */
  away: boolean;
  onBackToWorkspace: () => void;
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
      <div className="topbar-row">
      {p.away && <button type="button" className="back-pinned" onClick={p.onBackToWorkspace}>← Back to Workspace</button>}
      <label className="loc-select">
        Facility/Group Name
        <select value={p.locationId} onChange={(e) => p.onLocation(e.target.value)}>
          {!p.locations.length && <option value="">No locations yet</option>}
          {p.locations.map((l) => (
            <option key={l.location_id} value={l.location_id}>{l.service_location_name || l.group_name || 'Untitled location'}</option>
          ))}
        </select>
      </label>
      {loc && <button type="button" onClick={p.onEditLocation}>Edit location</button>}
      {loc && <button type="button" onClick={p.onFacility}>Facility/Group Details</button>}
      <button type="button" onClick={p.onAddLocation}>+ Add Location</button>
      {loc && (
        <div className="quick">
          <span className="quick-item"><b>Group NPI</b><CopyButton label="Group NPI" value={loc.group_npi} /></span>
          <span className="quick-item"><b>Tax ID/EIN</b><CopyButton label="Tax ID/EIN" value={digitsOnly(loc.ein_tin)} /></span>
          <span className="quick-item"><b>Billing</b><CopyButton label="Billing Address" value={billingAddress(loc)} /></span>
        </div>
      )}
      </div>
      <div className="topbar-row actions">
        <div className="tool-group" role="group" aria-label="Work">
        <label className="button">
          Import CAQH PDFs
          <input type="file" accept="application/pdf" multiple hidden
            onChange={(e) => { p.onImport([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </label>
        <button type="button" onClick={p.onRosterExport}>Roster Export</button>
        <button type="button" onClick={p.onExpirations}>Expirations</button>
        <button type="button" onClick={p.onPdfForms}>PDF Forms</button>
        <button type="button" onClick={p.onSheetForms}>Excel/CSV Forms</button>
        <button type="button" onClick={p.onAuditLog}>Audit Log</button>
        </div>
        <div className="tool-group" role="group" aria-label="Data">
        <button type="button" onClick={p.onSample}>Load Synthetic Sample Data</button>
        <button type="button" onClick={p.onBackup}>Export Encrypted Backup</button>
        <button type="button" onClick={p.onRestore}>Import Backup</button>
        </div>
        <div className="tool-group end" role="group" aria-label="App">
        <button type="button" onClick={p.onSettings}>Settings</button>
        <button type="button" onClick={p.onLock}>Lock</button>
        </div>
      </div>
    </header>
  );
}
