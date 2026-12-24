import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CopyButton } from '../ui/CopyButton';
import { useFieldError } from '../ui/field-error';
import { Modal } from '../ui/Modal';
import { confirmDiscard, useUnsaved } from '../ui/unsaved';
import { addMember, inviteFor, removeMember, saveMember, type Member } from './store';

/** Add someone and hand over their invite code, or change, re-invite or remove them. */
export function MemberDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const [m, setM] = useState(member);
  const [name, setName] = useState(member?.name ?? '');
  const [invite, setInvite] = useState('');
  const { fail, clear, mark, message } = useFieldError();
  const [asking, setAsking] = useState(false);
  const code = useRef<HTMLElement>(null);
  useUnsaved(name !== (m?.name ?? ''));
  useEffect(() => {
    let alive = true;
    if (m) inviteFor(m).then((v) => { if (alive) setInvite(v); }, () => { if (alive) fail('Can’t make the invite code.'); });
    return () => { alive = false; };
  }, [m]);
  const close = () => { if (confirmDiscard()) onClose(); };
  const attempt = async (job: () => Promise<void>) => {
    try { await job(); } catch (err) { fail(`Could not save: ${err instanceof Error ? err.message : String(err)}`); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return fail('Enter a name.', 'name');
    void attempt(async () => {
      if (!m) { setM(await addMember(name)); setName(name.trim()); return; }
      if (name.trim() !== m.name) await saveMember({ ...m, name: name.trim() });
      onClose();
    });
  };
  const title = member ? 'Edit Team Member' : 'Add Team Member';
  return (
    <Modal label={title} onClose={close} onSubmit={save}>
      <h2>{title}</h2>
      <label>Name<input {...mark('name')} autoComplete="off" maxLength={60} value={name} onChange={(e) => { setName(e.target.value); clear(); }} /></label>
      {m && (
        <>
          <div className="invite">
            <div className="invite-head"><h3>Invite code for {m.name}</h3><CopyButton label="invite code" value={invite} selectTarget={() => code.current} /></div>
            <code ref={code} className="invite-code" data-testid="invite-code">{invite}</code>
          </div>
          <ol className="invite-steps">
            <li>Send this code to {m.name}. It can’t open anything, but don’t post it in public.</li>
            <li>In ProviderKeep they choose Data, then Send Status to HQ, and paste it once.</li>
            <li>They email you the file it saves. Here you choose Open Status Files.</li>
          </ol>
        </>
      )}
      {message}
      {asking && m ? (
        <div className="row-actions" role="alertdialog" aria-label="Confirm remove">
          <p>Remove {m.name} and their last file from HQ? Their own ProviderKeep stays as it is.</p>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Keep</button>
          <button type="button" className="danger" onClick={() => void attempt(async () => { await removeMember(m.member_id); onClose(); })}>Remove</button>
        </div>
      ) : (
        <div className="row-actions">
          {member && <button type="button" className="danger-quiet" onClick={() => setAsking(true)}>Remove from team</button>}
          {!m && <button type="button" onClick={close}>Cancel</button>}
          <button type="submit" className="primary">{m ? 'Done' : 'Make Invite Code'}</button>
        </div>
      )}
    </Modal>
  );
}
