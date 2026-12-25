import { useState, type FormEvent } from 'react';
import { addDays, todayIso } from '../../core/model/dates';
import { ENROLLMENT_STATUSES } from '../../core/model/factories';
import { CONTACT_METHODS, type ContactMethod, type Enrollment, type EnrollmentStatus, type Payer } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { followUpDays, isApproved, isOpen, withFollowUp, withStatus } from './lifecycle';
import { patchEnrollment } from './store';

/** Logs one contact with the payer, the new status and when to chase next. */
export function FollowUpDialog({ enrollment: e, payer, who, where, onClose }: { enrollment: Enrollment; payer: Payer; who: string; where: string; onClose: () => void }) {
  const today = todayIso();
  const suggested = addDays(today, followUpDays(payer));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<ContactMethod>('Phone');
  const [contact, setContact] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<EnrollmentStatus>(e.status);
  const [next, setNext] = useState(isApproved(e) ? '' : suggested);
  const dirty = !!(contact || reference || note) || status !== e.status;
  useUnsaved(dirty);
  const close = () => { if (confirmDiscard()) onClose(); };
  const pickStatus = (s: EnrollmentStatus) => {
    setStatus(s);
    if (isApproved({ status: s })) setNext(''); else if (s === 'Info Needed') setNext(today); else if (!next) setNext(suggested);
  };
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!date || !note.trim()) return;
    await patchEnrollment(e, (cur) => withFollowUp(withStatus(cur, status, payer, date), { date, method, contact: contact.trim(), reference: reference.trim(), note: note.trim() }, next));
    onClose();
  }
  return (
    <Modal label="Log follow-up" onClose={close} onSubmit={(ev) => void submit(ev)}>
      <h2>Log follow-up</h2>
      <p className="hint">{who} · {payer.name} · {where}{payer.phone ? ` · Payer phone ${payer.phone}` : ''}</p>
      <label>What happened<textarea className="follow-note" rows={3} value={note} required onChange={(ev) => setNote(ev.target.value)} placeholder="e.g. Application received, in committee review" /></label>
      <div className="grid beside">
        <label>Date<DateInput value={date} onChange={setDate} /></label>
        <label>How<select value={method} onChange={(ev) => setMethod(ev.target.value as ContactMethod)}>{CONTACT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Spoke to<input value={contact} onChange={(ev) => setContact(ev.target.value)} /></label>
        <label>Call reference #<input value={reference} onChange={(ev) => setReference(ev.target.value)} /></label>
        <label>Status now<select value={status} onChange={(ev) => pickStatus(ev.target.value as EnrollmentStatus)}>{ENROLLMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Next follow-up<DateInput value={next} onChange={setNext} /></label>
      </div>
      {!next && isOpen({ ...e, status }) && <p className="hint">With no next date, this comes back to Today {followUpDays(payer)} days after it was sent.</p>}
      <p className="hint">Keep patient details out of notes.</p>
      <div className="row-actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!note.trim() || !date}>Save follow-up</button>
      </div>
    </Modal>
  );
}
