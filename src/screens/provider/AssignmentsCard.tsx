import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { remove, upsert } from '../../core/db/repo';
import { blankAssignment } from '../../core/model/factories';
import { isTerminated, type Location, type Provider } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';

const name = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';

export function AssignmentsCard({ provider, locations }: { provider: Provider; locations: Location[] }) {
  const pid = provider.provider_id;
  const assignments = useLiveQuery(() => db.assignments.where('provider_id').equals(pid).toArray(), [pid]) ?? [];
  const [error, setError] = useState('');

  async function toggle(l: Location, on: boolean) {
    setError('');
    if (on) {
      // The first location is primary. Count stored rows: the rendered list may still be loading.
      await db.transaction('rw', db.assignments, db.audit_log, async () => {
        const first = (await db.assignments.where('provider_id').equals(pid).count()) === 0;
        await upsert('assignments', { ...blankAssignment(pid, l.location_id), is_primary_location: first }, 'ui');
      });
      return;
    }
    const n = await db.enrollments.where({ provider_id: pid, location_id: l.location_id }).count();
    if (n) return setError(`Remove the ${n} enrollment${n === 1 ? '' : 's'} at this location first.`);
    await remove('assignments', [pid, l.location_id], 'ui');
  }

  // One transaction over the stored rows (not the rendered list), so there is never a moment
  // with two primaries or none, and a stale render can't skip a row.
  async function makePrimary(locationId: string) {
    await db.transaction('rw', db.assignments, db.audit_log, async () => {
      const rows = await db.assignments.where('provider_id').equals(pid).toArray();
      for (const a of rows) {
        const want = a.location_id === locationId;
        if (a.is_primary_location !== want) await upsert('assignments', { ...a, is_primary_location: want }, 'ui');
      }
    });
  }

  return (
    <section className="card" aria-label="Location assignments">
      <CardTitle title="Locations" />
      {!locations.length && <p className="empty">No locations yet.</p>}
      <ul className="assign">
        {locations.map((l) => {
          const a = assignments.find((x) => x.location_id === l.location_id);
          if (!a && isTerminated(l)) return null;
          return (
            <li key={l.location_id}>
              <label><input type="checkbox" checked={!!a} onChange={(e) => void toggle(l, e.target.checked)} /> {name(l)}{isTerminated(l) && ' (terminated)'}</label>
              {a && (
                <label className="primary">
                  <input type="radio" name={`primary-${pid}`} checked={a.is_primary_location} onChange={() => void makePrimary(l.location_id)}
                    aria-label={`Primary: ${name(l)}`} /> Primary
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
