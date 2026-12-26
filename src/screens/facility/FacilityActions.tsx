import { locationName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { deleteLocation, upsert } from '../../core/db/repo';
import { fmtDate } from '../../core/model/dates';
import { isTerminated, type Location } from '../../core/model/types';
import { Disclosure } from '../../ui/Disclosure';
import { Modal } from '../../ui/Modal';
import { terminateLocation } from '../shared/terminate';
import { TerminateForm } from '../shared/TerminateForm';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Terminate (soft: status + date, left out of active rosters) or Delete (hard, logged so it can be undone). */
export function FacilityActions({ location }: { location: Location }) {
  const [mode, setMode] = useState<null | 'terminate' | 'delete'>(null);
  const id = location.location_id;
  const uses = useLiveQuery(async () => ({
    providers: await db.assignments.where('location_id').equals(id).count(),
    enrollments: await db.enrollments.where('location_id').equals(id).count(),
  }), [id]);
  const name = locationName(location);
  const terminated = isTerminated(location);
  return (
    <div className="provider-actions">
      {terminated && <span className="badge bad" data-testid="facility-terminated">Terminated {fmtDate(location.termination_date ?? '')}</span>}
      {terminated && <button type="button" onClick={() => void upsert('locations', { ...location, status: 'Active', termination_date: '' }, 'ui')}>Reactivate</button>}
      <Disclosure label="More">
        {!terminated && <button type="button" onClick={() => setMode('terminate')}>Terminate</button>}
        <button type="button" className="danger-quiet" onClick={() => setMode('delete')}>Delete</button>
      </Disclosure>
      {mode === 'terminate' && (
        <TerminateForm scope={{ kind: 'location', id }} name={name} onCancel={() => setMode(null)}
          hint="Left out of active rosters, Today and Expirations. Its providers stay active."
          onTerminate={(date, picked, reason) => { void terminateLocation(location, date, picked, reason); setMode(null); }} />
      )}
      {mode === 'delete' && (
        <Modal label="Delete facility" onClose={() => setMode(null)}>
          <h2>Delete {name}?</h2>
          <p>This removes the facility{uses && (uses.providers || uses.enrollments)
            ? `, takes ${count(uses.providers, 'provider')} off it and deletes ${count(uses.enrollments, 'payer enrollment')} there` : ''}. Its saved files go too.
            The providers themselves stay. You can undo it in the Audit Log with Revert.</p>
          <p className="hint">Facility closed or left the group? Use Terminate instead. It keeps the record and lets you send termination requests to payers.</p>
          <div className="row-actions">
            <button type="button" onClick={() => setMode(null)}>Cancel</button>
            <button type="button" className="danger" onClick={() => { void deleteLocation(id); setMode(null); }}>Delete facility</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
