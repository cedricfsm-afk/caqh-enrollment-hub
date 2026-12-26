import { useRemembered } from '../../ui/remember';
import { useLiveQuery } from 'dexie-react-hooks';
import { Fragment, useEffect, useState } from 'react';
import { db } from '../../core/db/db';
import { remove, upsert } from '../../core/db/repo';
import { ENROLLMENT_ACTIONS, ENROLLMENT_STATUSES, blankEnrollment } from '../../core/model/factories';
import type { Enrollment, EnrollmentAction, EnrollmentStatus, Payer } from '../../core/model/types';
import { FindingsList, ReadinessPill } from '../../credentialing/readiness/ReadinessPill';
import type { Readiness } from '../../credentialing/readiness/types';
import { AddPayerDialog } from './AddPayerDialog';
import { fmtDate } from '../../core/model/dates';
import { cleanState } from '../../core/model/credentials';
import { FollowUpDialog } from '../../credentialing/enrollments/FollowUpDialog';
import { daysWaiting, isApproved, inNetworkSince, recredDue, startRound, withStatus } from '../../credentialing/enrollments/lifecycle';
import { patchEnrollment } from '../../credentialing/enrollments/store';
import { PayerSettings } from './PayerSettings';
import { WelcomeAndPlans } from './WelcomeAndPlans';
import { DateInput } from '../../ui/DateInput';
import { PlusIcon } from '../../ui/icons';

interface Props {
  providerId: string;
  locationId: string;
  /** Readiness for an enrolled payer at this provider × location. */
  readinessFor?: (payer: Payer) => Readiness | undefined;
  /** Two-letter state of the location: payers for other states are tucked away. */
  state?: string;
  /** Payer whose details should open (from Today). `n` changes on every request. */
  focus?: { payerId: string; n: number } | null;
  who?: string;
  where?: string;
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
function PayerInfo({ payer: p, onEdit }: { payer: Payer; onEdit: () => void }) {
  const facts = [p.payer_type, p.phone && `Phone: ${p.phone}`, p.submission_channel && `Submit by: ${p.submission_channel}`, p.aliases?.length && `Also called: ${p.aliases.join(', ')}`, p.notes].filter(Boolean);
  return (
    <p className="hint payer-info">
      {facts.join(' · ')}
      {p.portal_url && /^https?:/i.test(p.portal_url) && <>{facts.length ? ' · ' : ''}<a href={p.portal_url} target="_blank" rel="noopener noreferrer">Open payer portal</a></>}
      {(facts.length > 0 || p.portal_url) && ' '}<button type="button" className="link" onClick={onEdit}>Payer settings</button>
    </p>
  );
}

const ROUND_ACTIONS: EnrollmentAction[] = ['Recredential', 'Update', 'Reassignment', 'Add Location', 'Initial', 'Termination'];
const dash = (s: string) => (s ? fmtDate(s) : 'no date');

function Details({ payer, e, who, where }: { payer: Payer; e: Enrollment; who: string; where: string }) {
  const save = (patch: Partial<Enrollment>) => void patchEnrollment(e, (cur) => ({ ...cur, ...patch }));
  const [dialog, setDialog] = useState<null | 'follow-up' | 'payer'>(null);
  const [all, setAll] = useState(false);
  const [nextAction, setNextAction] = useState<EnrollmentAction>('Recredential');
  const notes = e.follow_ups ?? [];
  const rounds = e.history ?? [];
  const due = recredDue(e, payer);
  const since = inNetworkSince(e);
  const waiting = daysWaiting(e);
  const finished = isApproved(e) || e.status === 'Denied';
  return (
    <div className="enrollment-detail">
      <PayerInfo payer={payer} onEdit={() => setDialog('payer')} />
      <fieldset className="details" aria-label={`${payer.name} enrollment details`}>
        <legend className="detail-head">This request{waiting !== null && <span className="hint"> · with the payer {waiting} day{waiting === 1 ? '' : 's'}</span>}</legend>
        <label>Status<select value={e.status} onChange={(x) => { const s = x.target.value as EnrollmentStatus; void patchEnrollment(e, (cur) => withStatus(cur, s, payer)); }}>
          {ENROLLMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Action<select value={e.enrollment_action} onChange={(x) => save({ enrollment_action: x.target.value as EnrollmentAction })}>
          {ENROLLMENT_ACTIONS.map((s) => <option key={s}>{s}</option>)}</select></label>
        <TextInput label="Date submitted" type="date" value={e.date_submitted} onSave={(v) => save({ date_submitted: v })} />
        <TextInput label="Submission channel" value={e.submission_channel} onSave={(v) => save({ submission_channel: v })} />
        <TextInput label="Requested effective date" type="date" value={e.effective_date_requested} onSave={(v) => save({ effective_date_requested: v })} />
        <TextInput label="Actual effective date" type="date" value={e.effective_date_actual} onSave={(v) => save({ effective_date_actual: v })} />
        {isApproved(e) && <TextInput label="Approved on" type="date" value={e.approved_on ?? ''} onSave={(v) => save({ approved_on: v })} />}
        {(e.status === 'Denied' || e.appeal_by) && <>
          <TextInput label="Appeal by" type="date" value={e.appeal_by ?? ''} onSave={(v) => save({ appeal_by: v })} />
          <TextInput label="Appeal sent" type="date" value={e.appeal_sent ?? ''} onSave={(v) => save({ appeal_sent: v })} />
        </>}
        <TextInput label="Tracking / reference #" value={e.tracking_ref_no} onSave={(v) => save({ tracking_ref_no: v })} />
        <TextInput label="Owner / analyst" value={e.owner_analyst} onSave={(v) => save({ owner_analyst: v })} />
        <TextInput label="Missing items" value={e.missing_items_note} onSave={(v) => save({ missing_items_note: v })} />
        <TextInput label="Application fee" value={e.fee ?? ''} onSave={(v) => save({ fee: v })} />
        <TextInput label="Fee paid on" type="date" value={e.fee_paid_on ?? ''} onSave={(v) => save({ fee_paid_on: v })} />
        {e.enrollment_action === 'Termination' && (
          <TextInput label="Termination reason" value={e.termination_reason} onSave={(v) => save({ termination_reason: v })} />
        )}
        <label className="check"><input type="checkbox" checked={e.packet_ready} onChange={(x) => save({ packet_ready: x.target.checked })} /> Packet ready</label>
      </fieldset>
      <WelcomeAndPlans payer={payer} e={e} />
      <section aria-label={`${payer.name} follow-ups`}>
        <h3 className="detail-head">Follow-ups</h3>
        <div className="detail-row">
          <TextInput label="Next follow-up" type="date" value={e.next_follow_up ?? ''} onSave={(v) => save({ next_follow_up: v })} />
          <button type="button" onClick={() => setDialog('follow-up')}>Log follow-up</button>
        </div>
        {notes.length > 0 && (
          <ol className="trail">
            {(all ? notes : notes.slice(0, 3)).map((n) => (
              <li key={n.id}><b>{fmtDate(n.date)}</b> {[n.method, n.contact, n.reference && `Ref ${n.reference}`].filter(Boolean).join(' · ')}<span>{n.note}</span></li>
            ))}
          </ol>
        )}
        {notes.length > 3 && <button type="button" className="quiet" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${notes.length}`}</button>}
      </section>
      <section aria-label={`${payer.name} renewal and history`}>
        <h3 className="detail-head">Renewal and history</h3>
        {since !== null && <p className="hint">In network{since ? ` since ${fmtDate(since)}` : ''}.</p>}
        <div className="detail-row">
          <TextInput label="Recredentialing due" type="date" value={e.recred_due ?? ''} onSave={(v) => save({ recred_due: v })} />
          {due?.estimated && <span className="hint">Estimate: {fmtDate(due.date)}. Enter the payer's date when you have it.</span>}
        </div>
        {finished && (
          <div className="detail-row">
            <label>New request<select value={nextAction} onChange={(x) => setNextAction(x.target.value as EnrollmentAction)}>{ROUND_ACTIONS.map((a) => <option key={a}>{a}</option>)}</select></label>
            <button type="button" onClick={() => void patchEnrollment(e, (cur) => startRound(cur, nextAction))}>Start new request</button>
            <span className="hint">Moves this one into history.</span>
          </div>
        )}
        {rounds.length > 0 && (
          <ol className="trail" aria-label="Past requests">
            {rounds.map((r) => (
              <li key={r.id}><b>{r.enrollment_action}</b> {r.status}
                <span>Sent {dash(r.date_submitted)} · Effective {dash(r.effective_date_actual)}{r.tracking_ref_no ? ` · Ref ${r.tracking_ref_no}` : ''}{r.fee ? ` · Fee ${r.fee}` : ''}{r.appeal_sent ? ` · Appeal sent ${fmtDate(r.appeal_sent)}` : ''}</span></li>
            ))}
          </ol>
        )}
      </section>
      {dialog === 'follow-up' && <FollowUpDialog enrollment={e} payer={payer} who={who} where={where} onClose={() => setDialog(null)} />}
      {dialog === 'payer' && <PayerSettings payer={payer} onClose={() => setDialog(null)} />}
    </div>
  );
}

export function EnrollmentMatrix({ providerId, locationId, readinessFor, state = '', focus, who = '', where = '' }: Props) {
  const payers = useLiveQuery(() => db.payers.orderBy('sort_order').toArray(), []);
  const enrollments = useLiveQuery(
    () => db.enrollments.where({ provider_id: providerId, location_id: locationId }).toArray(), [providerId, locationId]) ?? [];
  const assigned = useLiveQuery(async () => !!(await db.assignments.get([providerId, locationId])), [providerId, locationId]);
  const [open, setOpen] = useRemembered<string | null>(`payer.open|${providerId}|${locationId}`, null);
  const [showAll, setShowAll] = useRemembered('payer.all', false);
  const focusId = focus?.payerId, focusN = focus?.n;
  const loaded = !!payers && assigned !== undefined;
  useEffect(() => {
    if (!focusId || !loaded) return;
    setOpen(focusId);
    document.getElementById(`payer-${focusId}`)?.scrollIntoView?.({ block: 'start' });
  }, [focusId, focusN, loaded]);
  const [why, setWhy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ payer: Payer; e: Enrollment } | null>(null);
  const [adding, setAdding] = useState(false);

  if (!payers || assigned === undefined) return null;
  if (!assigned) return <p className="empty">Assign this provider to this location first (Locations card), then enroll payers here.</p>;

  const here = cleanState(state);
  const elsewhere = (p: Payer) => !!here && !!p.state && p.state !== here && !enrollments.some((x) => x.payer_id === p.payer_id);
  const hidden = payers.filter(elsewhere);
  const shown = showAll ? payers : payers.filter((p) => !elsewhere(p));

  async function toggle(payer: Payer, e?: Enrollment) {
    if (!e) return upsert('enrollments', blankEnrollment(providerId, locationId, payer.payer_id), 'ui');
    if (e.status !== 'Draft') return setConfirming({ payer, e });
    await remove('enrollments', [providerId, locationId, payer.payer_id], 'ui');
  }

  return (
    <section className="matrix">
      <header><h2>Payer enrollments</h2>{where && <p className="hint">At {where}</p>}</header>
      <table>
        <thead><tr><th>Payer</th><th className="cell-center">Enrolled</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {shown.map((p) => {
            const e = enrollments.find((x) => x.payer_id === p.payer_id);
            const r = e ? readinessFor?.(p) : undefined;
            return (
              <Fragment key={p.payer_id}>
                <tr id={`payer-${p.payer_id}`}>
                  <th scope="row"><span className="payer-name">{p.name}</span>{" "}<span className="sub">{[p.category, p.is_custom && p.state].filter(Boolean).join(' · ')}</span></th>
                  <td className="cell-center"><input type="checkbox" aria-label={`Enroll in ${p.name}`} checked={!!e} onChange={() => void toggle(p, e)} /></td>
                  <td>{e && <span className={`status status-${e.status.replace(' ', '-').toLowerCase()}`}>{e.status}</span>}{' '}
                    {r && <ReadinessPill status={r.status} count={r.findings.length} expanded={why === p.payer_id}
                      onClick={() => setWhy(why === p.payer_id ? null : p.payer_id)} />}</td>
                  <td className="cell-end">{e && <button type="button" className="quiet" aria-expanded={open === p.payer_id} onClick={() => setOpen(open === p.payer_id ? null : p.payer_id)}>Details</button>}</td>
                </tr>
                {r && why === p.payer_id && <tr><td colSpan={4}><FindingsList readiness={r} title={`${p.name} readiness issues`} /></td></tr>}
                {e && open === p.payer_id && <tr><td colSpan={4}><Details payer={p} e={e} who={who} where={where} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {hidden.length > 0 && <button type="button" className="quiet" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
        {showAll ? 'Hide payers for other states' : `Show ${hidden.length} payer${hidden.length === 1 ? '' : 's'} for other states`}</button>}
      {confirming && (
        <div role="alertdialog" aria-label="Confirm removal" className="confirm">
          <p>Remove the {confirming.e.status} {confirming.payer.name} enrollment? Its status, follow-ups and history will be deleted. Welcome letters stay under Provider documents.</p>
          <button type="button" onClick={() => setConfirming(null)}>Keep</button>
          <button type="button" onClick={async () => {
            await remove('enrollments', [providerId, locationId, confirming.payer.payer_id], 'ui');
            setConfirming(null);
          }}>Remove</button>
        </div>
      )}
      {adding ? <AddPayerDialog onClose={() => setAdding(false)} /> : <button type="button" className="quiet add-payer" onClick={() => setAdding(true)}><PlusIcon />Add Custom Payer</button>}
    </section>
  );
}
