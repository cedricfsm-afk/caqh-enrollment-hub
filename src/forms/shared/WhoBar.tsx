import { locationName, providerName } from '../../core/model/names';
import type { ReactNode } from 'react';
import { isTerminated, type Assignment, type Location, type Provider } from '../../core/model/types';
import { PickMenu, pickSummary } from '../../ui/PickMenu';
import type { Picks } from './picks';

/** The facility, with its group when that is a different name. */
const placeName = (l: Location) => {
  const name = locationName(l);
  return `${l.group_name && l.group_name !== name ? `${name} (${l.group_name})` : name}${isTerminated(l) ? ' (terminated)' : ''}`;
};

/**
 * Who a form is for. Stays pinned at the top of the form screens, with the button that makes the file (`children`),
 * so a long field list never has to be scrolled.
 */
export function WhoBar({ picks, providers, locations, assignments, oneLocation = false, facilityOnly, onFacilityOnly, children }: {
  picks: Picks;
  providers: Provider[];
  locations: Location[];
  assignments: Assignment[];
  /** A PDF covers one location: the first one ticked. */
  oneLocation?: boolean;
  /** The form is for the facility or group alone: no provider to pick, and one file or row per facility. */
  facilityOnly: boolean;
  onFacilityOnly: (on: boolean) => void;
  children?: ReactNode;
}) {
  const { providerIds, setProviderIds, setLocationIds } = picks;
  const single = oneLocation && !facilityOnly;
  const locationIds = single ? picks.locationIds.slice(0, 1) : picks.locationIds;
  const here = new Set(assignments.filter((a) => locationIds.includes(a.location_id)).map((a) => a.provider_id));
  const flip = (id: string, on: boolean) => (cur: string[]) => (on ? [...cur, id] : cur.filter((x) => x !== id));
  const names = providers.filter((p) => providerIds.includes(p.provider_id)).map(providerName);
  const places = locations.filter((l) => locationIds.includes(l.location_id)).map(locationName);
  return (
    <div className="who-bar" role="group" aria-label="Who this form is for">
      <div className="who-mode">
        <span aria-hidden="true">Form is for</span>
        <div className="seg" role="group" aria-label="Form is for">
          <button type="button" aria-pressed={!facilityOnly} onClick={() => onFacilityOnly(false)}>Providers</button>
          <button type="button" aria-pressed={facilityOnly} onClick={() => onFacilityOnly(true)}>Group / Facility only</button>
        </div>
      </div>
      {single ? (
        <label className="who-place">Group / Facility
          <select value={locationIds[0] ?? ''} onChange={(e) => { const id = e.target.value; setLocationIds(() => (id ? [id] : [])); }}>
            <option value="">(none)</option>
            {locations.map((l) => <option key={l.location_id} value={l.location_id}>{placeName(l)}</option>)}
          </select>
        </label>
      ) : (
        <PickMenu label="Groups / Facilities" className="wide" search="Find a group or facility" summary={pickSummary(places, locations.length)}>
          {(needle) => {
            const list = locations.filter((l) => placeName(l).toLowerCase().includes(needle));
            return list.length ? list.map((l) => (
              <label key={l.location_id} className="inline">
                <input type="checkbox" checked={locationIds.includes(l.location_id)} onChange={(e) => setLocationIds(flip(l.location_id, e.target.checked))} />
                {placeName(l)}
              </label>
            )) : <p className="hint">{locations.length ? 'No group or facility matches.' : 'No locations yet. Add one in Facility Info first.'}</p>;
          }}
        </PickMenu>
      )}
      {!facilityOnly && <PickMenu label="Providers" className="wide" search="Find a provider" summary={pickSummary(names, providers.length)}
        tools={providers.length > 0 && (
          <>
            <label className="inline"><input type="checkbox" checked={names.length === providers.length}
              onChange={(e) => { const on = e.target.checked; setProviderIds(() => (on ? providers.map((p) => p.provider_id) : [])); }} />Select all</label>
            {locationIds.length > 0 && (
              <button type="button" className="link" onClick={() => setProviderIds(() => providers.filter((p) => here.has(p.provider_id)).map((p) => p.provider_id))}>
                {locationIds.length === 1 ? 'Everyone at this facility' : 'Everyone at these facilities'}
              </button>
            )}
          </>
        )}>
        {(needle) => {
          const list = providers.filter((p) => providerName(p).toLowerCase().includes(needle));
          return list.length ? list.map((p) => (
            <label key={p.provider_id} className="inline">
              <input type="checkbox" checked={providerIds.includes(p.provider_id)} onChange={(e) => setProviderIds(flip(p.provider_id, e.target.checked))} />
              {providerName(p)}
              {locationIds.length > 0 && !here.has(p.provider_id) && <span className="hint"> (not at {locationIds.length === 1 ? 'this facility' : 'these facilities'})</span>}
            </label>
          )) : <p className="hint">{providers.length ? 'No provider matches.' : 'No providers yet. Add one in Provider Info first.'}</p>;
        }}
      </PickMenu>}
      {children}
    </div>
  );
}
