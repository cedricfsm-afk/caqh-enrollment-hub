import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { blankAssignment, blankLocation } from '../../core/model/factories';
import { newId } from '../../core/model/id';
import type { CaqhPracticeLocation, Location, Provider } from '../../core/model/types';
import { applySameAsService, assignmentPatch, locationPatch, matchLocation, planFill, type FillConflict } from '../../imports/caqh/caqh-fill';
import { FillConflicts } from '../../imports/shared/FillConflicts';
import { CardTitle } from '../../ui/topics';

const name = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';

/** CAQH practice locations: create a clinic location from one, or fill the matching one. Assigns the provider too. */
export function CaqhLocationsCard({ provider, locations }: { provider: Provider; locations: Location[] }) {
  const pid = provider.provider_id;
  const assignments = useLiveQuery(() => db.assignments.where('provider_id').equals(pid).toArray(), [pid]) ?? [];
  const [ask, setAsk] = useState<{ i: number; loc: Location; list: FillConflict[]; patch: Record<string, string> } | null>(null);
  const [note, setNote] = useState<{ i: number; text: string } | null>(null);

  async function assign(c: CaqhPracticeLocation, locationId: string) {
    const cur = assignments.find((a) => a.location_id === locationId);
    const base = cur ?? { ...blankAssignment(pid, locationId), is_primary_location: !assignments.some((a) => a.is_primary_location) };
    const extra = assignmentPatch(base, c);
    if (!cur || Object.keys(extra).length) await upsert('assignments', { ...base, ...extra }, 'ui');
  }

  async function create(i: number, c: CaqhPracticeLocation) {
    const l = applySameAsService({ ...blankLocation(newId()), ...locationPatch(c) } as Location);
    await upsert('locations', l, 'ui');
    await assign(c, l.location_id);
    setNote({ i, text: `Created "${name(l)}" and assigned this provider.` });
  }

  async function fill(i: number, c: CaqhPracticeLocation, loc: Location) {
    const patch = locationPatch(c);
    const plan = planFill(loc, patch);
    const n = Object.keys(plan.updates).length;
    if (n) await upsert('locations', applySameAsService({ ...loc, ...plan.updates } as Location), 'ui');
    await assign(c, loc.location_id);
    setNote({ i, text: `Filled ${n} blank field${n === 1 ? '' : 's'}.${plan.conflicts.length ? ' Some fields already have a value:' : ''}` });
    setAsk(plan.conflicts.length ? { i, loc: { ...loc, ...plan.updates } as Location, list: plan.conflicts, patch } : null);
  }

  async function replace(fields: string[]) {
    if (!ask) return;
    const next = { ...ask.loc, ...Object.fromEntries(fields.map((f) => [f, ask.patch[f]])) } as Location;
    await upsert('locations', applySameAsService(next), 'ui');
    setNote({ i: ask.i, text: `Replaced ${fields.length} field${fields.length === 1 ? '' : 's'}.` });
    setAsk(null);
  }

  if (!provider.caqh_practice_locations.length) return null;
  return (
    <section className="card" aria-label="CAQH practice locations">
      <CardTitle title="Practice locations in CAQH" />
      <ul className="caqh-locs">
        {provider.caqh_practice_locations.map((c, i) => {
          const match = matchLocation(locations, c);
          return (
            <li key={i}>
              {c.name} — {c.address_1}{c.address_2 ? `, ${c.address_2}` : ''}, {c.city}, {c.state} {c.zip}{' '}
              {match
                ? <button type="button" aria-label={`Fill location from ${c.name}`} onClick={() => void fill(i, c, match)}>Fill “{name(match)}” from this</button>
                : <button type="button" aria-label={`Create location from ${c.name}`} onClick={() => void create(i, c)}>Create location from this</button>}
              {note?.i === i && <p role="status" className="hint">{note.text}</p>}
              {ask?.i === i && <FillConflicts conflicts={ask.list} onApply={(f) => void replace(f)} onKeep={() => setAsk(null)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
