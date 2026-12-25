import { locationName, providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { isApproved, isOpen } from '../../credentialing/enrollments/lifecycle';
import { todayIso } from '../../core/model/dates';
import type { Enrollment } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';

/** Whose enrollments end: one provider's, or everyone's at one facility. */
export type EndScope = { kind: 'provider' | 'location'; id: string };

const keyOf = (e: Enrollment) => `${e.provider_id}|${e.location_id}|${e.payer_id}`;
export const enrollmentsOf = (s: EndScope): Promise<Enrollment[]> =>
  db.enrollments.where(s.kind === 'provider' ? 'provider_id' : 'location_id').equals(s.id).toArray();

/** Enrollments the payer has, or is working on, that are not being ended yet. Drafts were never sent and denials are over. */
async function liveEnrollments(scope: EndScope) {
  const rows = (await enrollmentsOf(scope)).filter((e) => (isOpen(e) || isApproved(e)) && e.enrollment_action !== 'Termination');
  const [providers, locations, payers] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.payers.toArray()]);
  return rows.map((e) => {
    const l = locations.find((x) => x.location_id === e.location_id);
    const p = providers.find((x) => x.provider_id === e.provider_id);
    const payer = payers.find((x) => x.payer_id === e.payer_id)?.name ?? 'Payer';
    const label = scope.kind === 'provider'
      ? `${payer} at ${l ? locationName(l) : 'a deleted location'} (${e.status})`
      : `${p ? providerName(p) : 'A deleted provider'}: ${payer} (${e.status})`;
    return { e, key: keyOf(e), label };
  }).sort((a, b) => (scope.kind === 'location' ? a.label.localeCompare(b.label) : 0));
}

/** Termination date, and which live enrollments become Termination requests. */
export function TerminateForm({ scope, name, hint, onCancel, onTerminate }: {
  scope: EndScope; name: string; hint: string; onCancel: () => void;
  onTerminate: (date: string, enrollments: Enrollment[], reason: string) => void;
}) {
  const [date, setDate] = useState(todayIso());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const live = useLiveQuery(() => liveEnrollments(scope), [scope.kind, scope.id]);
  const ending = (live ?? []).filter((x) => !off.has(x.key));
  return (
    <form className="confirm" aria-label={`Terminate ${scope.kind === 'provider' ? 'provider' : 'facility'}`}
      onSubmit={(e) => { e.preventDefault(); if (date && live) onTerminate(date, ending.map((x) => x.e), reason); }}>
      <label>Termination date<DateInput value={date} onChange={setDate} /></label>
      <span className="hint">{hint}</span>
      {!!live?.length && (
        <fieldset className="end-enrollments">
          <legend>Live enrollments to end</legend>
          <p className="hint">Ticked ones get the action Termination, so you can send the request to the payer.</p>
          {live.length > 5 && (
            <label className="inline"><input type="checkbox" checked={!off.size}
              onChange={(e) => setOff(e.target.checked ? new Set() : new Set(live.map((x) => x.key)))} />Select all ({live.length})</label>
          )}
          <div className="end-list">
            {live.map((x) => (
              <label key={x.key} className="inline"><input type="checkbox" checked={!off.has(x.key)} onChange={() => setOff((c) => {
                const n = new Set(c);
                if (n.has(x.key)) n.delete(x.key); else n.add(x.key);
                return n;
              })} />{x.label}</label>
            ))}
          </div>
          <label>Termination reason (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </fieldset>
      )}
      <button type="button" onClick={onCancel}>Cancel</button>
      <button type="submit" disabled={!date || !live}>Terminate {name}</button>
    </form>
  );
}
