import { locationName, providerName } from '../../core/model/names';
import type { ReactNode } from 'react';
import { isTerminated, type Location, type Payer, type Provider } from '../../core/model/types';
import type { Picks } from './picks';

/**
 * Who one document is for: one provider (or the facility alone), one facility, one payer. The pinned bar of screens
 * that make a single file. WhoBar is its sister for many at once; both share the same picks.
 */
export function OneWho({ what, picks, providers, locations, payers, payerId, onPayer, noPayer, facilityOnly, onFacilityOnly, onChange, children }: {
  /** e.g. "Packet". */
  what: string;
  picks: Picks;
  providers: Provider[];
  locations: Location[];
  payers: Payer[];
  payerId: string;
  onPayer: (id: string) => void;
  /** The choice for no payer. */
  noPayer: string;
  facilityOnly: boolean;
  onFacilityOnly: (on: boolean) => void;
  onChange?: () => void;
  children?: ReactNode;
}) {
  const pid = picks.providerIds[0] ?? '', lid = picks.locationIds[0] ?? '';
  const did = (then: () => void) => { then(); onChange?.(); };
  return (
    <div className="who-bar" role="group" aria-label={`Who this ${what.toLowerCase()} is for`}>
      <div className="who-mode">
        <span aria-hidden="true">{what} is for</span>
        <div className="seg" role="group" aria-label={`${what} is for`}>
          <button type="button" aria-pressed={!facilityOnly} onClick={() => did(() => onFacilityOnly(false))}>Provider</button>
          <button type="button" aria-pressed={facilityOnly} onClick={() => did(() => onFacilityOnly(true))}>Group / Facility only</button>
        </div>
      </div>
      {!facilityOnly && (
        <label className="who-place">Provider<select value={providers.some((p) => p.provider_id === pid) ? pid : ''} onChange={(e) => { const id = e.target.value; did(() => picks.setProviderIds(() => (id ? [id] : []))); }}>
          <option value="">Pick a provider</option>{providers.map((p) => <option key={p.provider_id} value={p.provider_id}>{providerName(p)}{isTerminated(p) ? ' (terminated)' : ''}</option>)}</select></label>
      )}
      <label className="who-place">Group / Facility<select value={locations.some((l) => l.location_id === lid) ? lid : ''} onChange={(e) => { const id = e.target.value; did(() => picks.setLocationIds(() => (id ? [id] : []))); }}>
        <option value="">Pick a facility</option>{locations.map((l) => <option key={l.location_id} value={l.location_id}>{locationName(l)}{isTerminated(l) ? ' (terminated)' : ''}</option>)}</select></label>
      <label className="who-place">Payer<select value={payerId} onChange={(e) => { const id = e.target.value; did(() => onPayer(id)); }}>
        <option value="">{noPayer}</option>{payers.map((p) => <option key={p.payer_id} value={p.payer_id}>{p.name}</option>)}</select></label>
      {children}
    </div>
  );
}
