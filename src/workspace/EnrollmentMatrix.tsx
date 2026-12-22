import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useState } from 'react';
import { db } from '../db/db';
import { remove, upsert } from '../db/repo';
import { ENROLLMENT_ACTIONS, ENROLLMENT_STATUSES, blankEnrollment } from '../model/factories';
import type { Enrollment, EnrollmentAction, EnrollmentStatus, Payer } from '../model/types';
import { FindingsList, ReadinessPill } from '../readiness/ReadinessPill';
import type { Readiness } from '../readiness/types';
import { AddPayerDialog } from './AddPayerDialog';
import { DateInput } from '../ui/DateInput';

interface Props {
  providerId: string;
  locationId: string;
  /** Readiness for an enrolled payer at this provider × location. */
  readinessFor?: (payer: Payer) => Readiness | undefined;
}

function TextInput({ label, value, type = 'text', onSave }: { label: string; value: string; type?: 'text' | 'date'; onSave: (v: string) => void }) {
  return (
    <label>{label}
      {type === 'date'
        ? <DateInput value={value} onChange={onSave} />
        : <input type="text" defaultValue={value} key={value} onBlur={(e) => e.target.value !== value && onSave(e.target.value)} />}
    </label>
  );
}

/** What is saved about the payer itself. The portal opens only on a click. */
function PayerInfo({ payer: p }: { payer: Payer }) {
  const facts = [p.payer_type, p.submission_channel && `Submit by: ${p.submission_channel}`, p.aliases?.length && `Also called: ${p.aliases.join(', ')}`, p.notes].filter(Boolean);
  if (!facts.length && !p.portal_url) return null;
  return (
    <p className="hint payer-info">
      {facts.join(' · ')}
      {p.portal_url && /^https?:/i.test(p.portal_url) && <>{facts.length ? ' · ' : ''}<a href={p.portal_url} target="_blank" rel="noopener noreferrer">Open payer portal</a></>}
    </p>
  );
}

function Details({ payer, e }: { payer: Payer; e: Enrollment }) {
  const save = (patch: Partial<Enrollment>) => void upsert('enrollments', { ...e, ...patch }, 'ui');
  return (
    <fieldset className="details" aria-label={`${payer.name} enrollment details`}>
      <legend className="sr-only">{payer.name} enrollment details</legend>
      <label>Status<select value={e.status} onChange={(x) => save({ status: x.target.value as EnrollmentStatus })}>
        {ENROLLMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
      <label>Action<select value={e.enrollment_action} onChange={(x) => save({ enrollment_action: x.target.value as EnrollmentAction })}>
        {ENROLLMENT_ACTIONS.map((s) => <option key={s}>{s}</option>)}</select></label>
      <TextInput label="Requested effective date" type="date" value={e.effective_date_requested} onSave={(v) => save({ effective_date_requested: v })} />
      <TextInput label="Submission channel" value={e.submission_channel} onSave={(v) => save({ submission_channel: v })} />
      <TextInput label="Date submitted" type="date" value={e.date_submitted} onSave={(v) => save({ date_submitted: v })} />
      <TextInput label="Tracking / reference #" value={e.tracking_ref_no} onSave={(v) => save({ tracking_ref_no: v })} />
      <TextInput label="Actual effective date" type="date" value={e.effective_date_actual} onSave={(v) => save({ effective_date_actual: v })} />
      <TextInput label="Owner / analyst" value={e.owner_analyst} onSave={(v) => save({ owner_analyst: v })} />
      <TextInput label="Missing items" value={e.missing_items_note} onSave={(v) => save({ missing_items_note: v })} />
      {e.enrollment_action === 'Termination' && (
        <TextInput label="Termination reason" value={e.termination_reason} onSave={(v) => save({ termination_reason: v })} />
      )}
      <label className="check"><input type="checkbox" checked={e.packet_ready} onChange={(x) => save({ packet_ready: x.target.checked })} /> Packet ready</label>
    </fieldset>
  );
}

export function EnrollmentMatrix({ providerId, locationId, readinessFor }: Props) {
  const payers = useLiveQuery(() => db.payers.orderBy('sort_order').toArray(), []);
  const enrollments = useLiveQuery(
    () => db.enrollments.where({ provider_id: providerId, location_id: locationId }).toArray(), [providerId, locationId]) ?? [];
  const assigned = useLiveQuery(async () => !!(await db.assignments.get([providerId, locationId])), [providerId, locationId]);
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ payer: Payer; e: Enrollment } | null>(null);
  const [adding, setAdding] = useState(false);

  if (!payers || assigned === undefined) return null;
  if (!assigned) return <p className="empty">Assign this provider to this location first (Locations card), then enroll payers here.</p>;

  async function toggle(payer: Payer, e?: Enrollment) {
    if (!e) return upsert('enrollments', blankEnrollment(providerId, locationId, payer.payer_id), 'ui');
    if (e.status !== 'Draft') return setConfirming({ payer, e });
    await remove('enrollments', [providerId, locationId, payer.payer_id], 'ui');
  }

  return (
    <section className="matrix">
      <h2>Payer enrollments</h2>
      <table>
        <thead><tr><th>Payer</th><th className="cell-center">Enrolled</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {payers.map((p) => {
            const e = enrollments.find((x) => x.payer_id === p.payer_id);
            const r = e ? readinessFor?.(p) : undefined;
            return (
              <Fragment key={p.payer_id}>
                <tr>
                  <th scope="row"><span className="payer-name">{p.name}</span>{" "}<span className="sub">{[p.category, p.is_custom && p.state].filter(Boolean).join(' · ')}</span></th>
                  <td className="cell-center"><input type="checkbox" aria-label={`Enroll in ${p.name}`} checked={!!e} onChange={() => void toggle(p, e)} /></td>
                  <td>{e && <span className={`status status-${e.status.replace(' ', '-').toLowerCase()}`}>{e.status}</span>}{' '}
                    {r && <ReadinessPill status={r.status} count={r.findings.length} expanded={why === p.payer_id}
                      onClick={() => setWhy(why === p.payer_id ? null : p.payer_id)} />}</td>
                  <td className="cell-end">{e && <button type="button" className="quiet" aria-expanded={open === p.payer_id} onClick={() => setOpen(open === p.payer_id ? null : p.payer_id)}>Details</button>}</td>
                </tr>
                {r && why === p.payer_id && <tr><td colSpan={4}><FindingsList readiness={r} title={`${p.name} readiness issues`} /></td></tr>}
                {e && open === p.payer_id && <tr><td colSpan={4}><PayerInfo payer={p} /><Details payer={p} e={e} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {confirming && (
        <div role="alertdialog" aria-label="Confirm removal" className="confirm">
          <p>Remove the {confirming.e.status} {confirming.payer.name} enrollment? Its status and tracking details will be deleted.</p>
          <button type="button" onClick={() => setConfirming(null)}>Keep</button>
          <button type="button" onClick={async () => {
            await remove('enrollments', [providerId, locationId, confirming.payer.payer_id], 'ui');
            setConfirming(null);
          }}>Remove</button>
        </div>
      )}
      {adding ? <AddPayerDialog onClose={() => setAdding(false)} /> : <button type="button" className="quiet add-payer" onClick={() => setAdding(true)}>+ Add Custom Payer</button>}
    </section>
  );
}
