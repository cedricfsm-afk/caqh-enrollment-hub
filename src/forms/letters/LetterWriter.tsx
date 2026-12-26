import { locationName, providerName } from '../../core/model/names';
import { copyKeys } from '../../ui/device';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { useUsername } from '../../core/db/username';
import { logLetter } from '../../credentialing/audit/audit';
import { db } from '../../core/db/db';
import { FollowUpDialog } from '../../credentialing/enrollments/FollowUpDialog';
import { todayIso } from '../../core/model/dates';
import { letterFileName } from '../pdf/pdf';
import { downloadBytes } from '../../ui/download';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/topics';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { OneWho } from '../shared/OneWho';
import type { Picks } from '../shared/picks';
import { CopyButton } from '../../ui/CopyButton';
import { FIELDS, LETTERS, blanks, fillLetter, loadLetterEdits, mismatch, saveLetterEdit, splitSubject, type Letter, type LetterId } from './letters';
import { AUDIENCES, isEmail } from './templates';

const byName = <T,>(name: (x: T) => string) => (a: T, b: T) => name(a).localeCompare(name(b));

function EditTemplate({ letter, start, own, onClose }: { letter: Letter; start: string; own: boolean; onClose: () => void }) {
  const [body, setBody] = useState(start);
  useUnsaved(body !== start);
  const close = () => { if (confirmDiscard()) onClose(); };
  return (
    <Modal label="Edit template" className="wide" onClose={close} onSubmit={(e) => { e.preventDefault(); if (body.trim()) void saveLetterEdit(letter.id, body === letter.body ? null : body).then(onClose); }}>
      <h2>Edit template: {letter.label}</h2>
      <p className="hint">Changes the wording for every new letter of this kind. Words in {'{ }'} are filled from your records: {Object.keys(FIELDS).map((k) => `{${k}}`).join(' ')}</p>
      <textarea className="letter-text" aria-label="Template text" rows={20} value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row-actions">
        {(own || body !== letter.body) && <button type="button" className="quiet" onClick={() => setBody(letter.body)}>Use the original wording</button>}
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!body.trim()}>Save template</button>
      </div>
    </Modal>
  );
}

/** Letters and emails filled from the record, ready to copy or save as a PDF. The app sends nothing. */
export function LetterWriter({ picks }: { picks: Picks }) {
  const today = todayIso();
  const username = useUsername() ?? '';
  const data = useLiveQuery(async () => {
    const [providers, locations, payers, edits] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.payers.toArray(), loadLetterEdits()]);
    return { providers: providers.sort(byName(providerName)), locations: locations.sort(byName(locationName)), payers: payers.sort(byName((p) => p.name)), edits };
  }, []);
  const [facilityOnly, setFacilityOnly] = useState(false);
  const [payerId, setPayerId] = useState('');
  const [kind, setKind] = useState<LetterId>('follow_up');
  /** Typed changes, by letter and who it is for, so looking at another one does not lose them. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);

  const provider = facilityOnly ? null : data?.providers.find((p) => p.provider_id === picks.providerIds[0]) ?? null;
  const location = data?.locations.find((l) => l.location_id === picks.locationIds[0]) ?? null;
  const payer = data?.payers.find((p) => p.payer_id === payerId) ?? null;
  const pid = provider?.provider_id ?? '', lid = location?.location_id ?? '';
  const enrollment = useLiveQuery(async () => (pid && lid && payerId ? db.enrollments.get([pid, lid, payerId]) : undefined), [pid, lid, payerId]);
  if (!data) return null;
  // A facility alone gets the letters that make sense without a provider.
  const choices = LETTERS.filter((l) => !facilityOnly || (!isEmail(l) && !l.provider));
  const letter = choices.find((l) => l.id === kind) ?? choices.find((l) => l.id === 'follow_up')!;
  const email = isEmail(letter);
  const template = data.edits[letter.id] ?? letter.body;
  const key = [letter.id, pid, lid, payerId].join('|');
  const fresh = fillLetter(template, { provider, location, payer, enrollment, username, today });
  const text = typed[key] ?? fresh;
  const ready = facilityOnly ? !!location : !!provider;
  const open = blanks(text);
  const { subject, message } = email ? splitSubject(text) : { subject: '', message: text };
  const wrong = ready ? mismatch(letter, enrollment, payer) : '';
  const address = letter.to === 'provider' ? provider?.caqh_profile?.email?.trim() : letter.to === 'office' ? location?.office_manager_email?.trim() : '';
  const who = provider ? providerName(provider) : location ? locationName(location) : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setMsg(email ? 'Message copied. Paste it into your email.' : 'Copied. Paste it into your email or the payer’s portal.');
    } catch {
      box.current?.select();
      setMsg(`Clipboard blocked. The text is selected: press ${copyKeys()}.`);
    }
  };
  const save = async () => {
    const { blockPdf } = await import('../../files/block-pdf');
    const name = letterFileName(who, letter.label, payer?.name ?? '', today);
    downloadBytes(await blockPdf(letter.label, [{ kind: 'p', text }], { margin: 72 }), name, 'application/pdf');
    await logLetter(letter.label, who, payer?.name ?? '');
    setMsg(`Saved ${name}.`);
  };
  return (
    <section className="expirations pdf-filler letters" aria-label="Letter writer">
      <OneWho what="Letter" picks={picks} providers={data.providers} locations={data.locations} payers={data.payers} payerId={payerId} onPayer={setPayerId} noPayer="Pick a payer"
        facilityOnly={facilityOnly} onFacilityOnly={setFacilityOnly} onChange={() => setMsg('')}>
        {email && <button type="button" className="primary" disabled={!ready} onClick={() => void copy()}>Copy message</button>}
        {!email && <button type="button" className="primary" disabled={!ready} onClick={() => void save().catch(() => setMsg('The letter could not be made. Nothing was saved.'))}>Download PDF</button>}
        {msg && <p role="status" className="exp-msg">{msg}</p>}
      </OneWho>
      <div className="exp-filters">
        <label>Template<select className="letter-kind" value={letter.id} onChange={(e) => { setKind(e.target.value as LetterId); setMsg(''); }}>{AUDIENCES.filter((a) => choices.some((l) => l.to === a.id)).map((a) => <optgroup key={a.id} label={a.label}>{choices.filter((l) => l.to === a.id).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</optgroup>)}</select></label>
        <button type="button" onClick={() => setEditing(true)}>Edit template</button>
        {ready && !email && <button type="button" onClick={() => void copy()}>Copy letter</button>}
        {ready && enrollment && payer && <button type="button" onClick={() => setLogging(true)}>Log as follow-up</button>}
        {ready && typed[key] !== undefined && typed[key] !== fresh && <button type="button" className="quiet" onClick={() => setTyped(({ [key]: _, ...rest }) => rest)}>Start over</button>}
      </div>
      {!ready ? <EmptyState icon="pen" title="Write a letter or email in a minute">Pick {facilityOnly ? 'the facility' : 'the provider, the facility'} and the payer above. The text is filled from your records, and you can change any word before you save it.</EmptyState> : (
        <>
          {email && (
            <div className="email-fields">
              {letter.to !== 'other' && <div className="email-line"><span>Send to</span>{address ? <CopyButton label="email address" value={address} /> : <span className="hint">No email on file for {letter.to === 'office' ? 'the office manager' : 'this provider'}</span>}</div>}
              <div className="email-line"><span>Subject</span><CopyButton label="subject" value={subject} /></div>
            </div>
          )}
          <div className="letter-notes">
            {wrong && <p className="warning" role="alert">{wrong}</p>}
            <p className={open.length ? 'warning' : 'hint'}>{open.length ? `Still to fill in: ${open.join(', ')}.` : 'Read it once before you send it. This app sends nothing.'}</p>
          </div>
          <textarea ref={box} className="letter-text" aria-label="Letter" rows={email ? 24 : 30} value={text} onChange={(e) => { setTyped({ ...typed, [key]: e.target.value }); setMsg(''); }} />
        </>
      )}
      {editing && <EditTemplate letter={letter} start={template} own={!!data.edits[letter.id]} onClose={() => setEditing(false)} />}
      {logging && enrollment && payer && <FollowUpDialog enrollment={enrollment} payer={payer} who={who} where={location ? locationName(location) : ''} onClose={() => setLogging(false)} />}
    </section>
  );
}
