import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db/db';
import { deleteProvider, upsert } from '../db/repo';
import { locationName } from '../export/roster';
import { fmtDate, todayIso } from '../model/dates';
import { isTerminated, type Enrollment, type Provider } from '../model/types';
import { DateInput } from '../ui/DateInput';
import { Modal } from '../ui/Modal';

const name = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'this provider';

const keyOf = (e: Enrollment) => `${e.location_id}|${e.payer_id}`;

/** Enrollments the payer has, or is working on, that are not being ended yet. Drafts were never sent and denials are over. */
async function liveEnrollments(providerId: string) {
  const rows = (await db.enrollments.where('provider_id').equals(providerId).toArray())
    .filter((e) => ['Submitted', 'In Review', 'Approved'].includes(e.status) && e.enrollment_action !== 'Termination');
  const [locations, payers] = await Promise.all([db.locations.toArray(), db.payers.toArray()]);
  return rows.map((e) => {
    const l = locations.find((x) => x.location_id === e.location_id);
    return { e, key: keyOf(e), label: `${payers.find((p) => p.payer_id === e.payer_id)?.name ?? 'Payer'} at ${l ? locationName(l) : 'a deleted location'} (${e.status})` };
  });
}

/** Terminates the provider and turns the picked enrollments into Termination requests, all or nothing. */
export async function terminateProvider(provider: Provider, date: string, enrollmentKeys: string[], reason: string): Promise<void> {
  await db.transaction('rw', db.providers, db.enrollments, db.audit_log, async () => {
    for (const e of await db.enrollments.where('provider_id').equals(provider.provider_id).toArray()) {
      if (!enrollmentKeys.includes(keyOf(e))) continue;
      await upsert('enrollments', { ...e, enrollment_action: 'Termination', termination_reason: reason.trim() || e.termination_reason }, 'ui');
    }
    await upsert('providers', { ...provider, status: 'Terminated', termination_date: date }, 'ui');
  });
}

/** Terminate (soft: status + date, hidden from active rosters) or Delete (hard, logged so it can be undone). */
export function ProviderActions({ provider, onDeleted, onLogins }: { provider: Provider; onDeleted?: () => void; onLogins?: () => void }) {
  const [mode, setMode] = useState<null | 'terminate' | 'delete'>(null);
  const [date, setDate] = useState(todayIso());
  const terminated = isTerminated(provider);
  const live = useLiveQuery(() => liveEnrollments(provider.provider_id), [provider.provider_id]) ?? [];
  const [off, setOff] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const ending = live.filter((x) => !off.has(x.key));
  return (
    <div className="provider-actions">
      {onLogins && <button type="button" onClick={onLogins}>Logins</button>}
      {terminated && <span className="badge bad" data-testid="terminated-badge">Terminated {fmtDate(provider.termination_date ?? '')}</span>}
      {terminated
        ? <button type="button" onClick={() => void upsert('providers', { ...provider, status: 'Active', termination_date: '' }, 'ui')}>Reactivate</button>
        : <button type="button" onClick={() => { setDate(todayIso()); setOff(new Set()); setReason(''); setMode('terminate'); }}>Terminate</button>}
      <button type="button" className="danger-quiet" onClick={() => setMode('delete')}>Delete</button>
      {mode === 'terminate' && (
        <form className="confirm" aria-label="Terminate provider"
          onSubmit={(e) => { e.preventDefault(); if (!date) return; void terminateProvider(provider, date, ending.map((x) => x.key), reason); setMode(null); }}>
          <label>Termination date<DateInput value={date} onChange={setDate} /></label>
          <span className="hint">Hidden from active rosters unless you choose to show terminated providers.</span>
          {live.length > 0 && (
            <fieldset className="end-enrollments">
              <legend>Live enrollments to end</legend>
              <p className="hint">Ticked ones get the action Termination, so you can send the request to the payer.</p>
              {live.map((x) => (
                <label key={x.key} className="inline"><input type="checkbox" checked={!off.has(x.key)} onChange={() => setOff((c) => {
                  const n = new Set(c);
                  if (n.has(x.key)) n.delete(x.key); else n.add(x.key);
                  return n;
                })} />{x.label}</label>
              ))}
              <label>Termination reason (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            </fieldset>
          )}
          <button type="button" onClick={() => setMode(null)}>Cancel</button>
          <button type="submit" disabled={!date}>Terminate {name(provider)}</button>
        </form>
      )}
      {mode === 'delete' && (
        <Modal label="Delete provider" onClose={() => setMode(null)}>
          <h2>Delete {name(provider)}?</h2>
          <p>This removes the provider and their location assignments, payer enrollments and saved logins.
            A snapshot is saved in the Audit Log, so you can undo it there with Revert.</p>
          <p className="hint">To keep the record but take it off rosters, use Terminate instead.</p>
          <div className="row-actions">
            <button type="button" onClick={() => setMode(null)}>Cancel</button>
            <button type="button" className="danger" onClick={() => { void deleteProvider(provider.provider_id).then(() => onDeleted?.()); setMode(null); }}>
              Delete permanently
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
