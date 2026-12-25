import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { db } from '../core/db/db';
import { fmtDate, todayIso } from '../core/model/dates';
import { isTerminated } from '../core/model/types';
import { Modal } from '../ui/Modal';
import { downloadText } from '../ui/download';
import { loadStatus } from './build-status';
import { readInvite, sealStatus, type Invite } from './status-file';

const INVITE = 'hq_invite';
const LAST_SENT = 'hq_last_sent';

export const statusFileName = (name: string, today = todayIso()): string =>
  `providerkeep-status-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team'}-${today}.json`;

/** Makes the locked file for the team lead's HQ. Asks for the invite code the first time. */
export function SendStatus({ onClose }: { onClose: () => void }) {
  const state = useLiveQuery(async () => ({
    invite: (await db.meta.get(INVITE))?.value as Invite | undefined,
    last: ((await db.meta.get(LAST_SENT))?.value as string | undefined) ?? '',
    providers: await db.providers.filter((p) => !isTerminated(p)).count(),
  }), []);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  async function connect(e: FormEvent) {
    e.preventDefault();
    const invite = await readInvite(code);
    if (!invite) return setError('That is not a full invite code. Copy all of it and paste it again.');
    setError('');
    setCode('');
    await db.meta.put({ key: INVITE, value: invite });
  }
  async function send(invite: Invite) {
    setBusy(true);
    setError('');
    try {
      const name = statusFileName(invite.name);
      downloadText(await sealStatus(await loadStatus(invite.member_id), invite.hq), name, 'application/json');
      await db.meta.put({ key: LAST_SENT, value: todayIso() });
      setSaved(name);
    } catch (err) {
      setError(`The file was not made: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
  }

  if (!state) return null;
  const { invite, last, providers } = state;
  if (!invite) {
    return (
      <Modal label="Send status to HQ" onClose={onClose} onSubmit={connect}>
        <h2>Send Status to HQ</h2>
        <p>For teams. Your team lead makes an invite code for you in ProviderKeep HQ. You paste it here once.</p>
        <label>Invite code<textarea rows={5} spellCheck={false} autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="row-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!code.trim()}>Continue</button>
        </div>
      </Modal>
    );
  }
  if (saved) {
    return (
      <Modal label="Send status to HQ" onClose={onClose}>
        <h2>Send Status to HQ</h2>
        <p role="status">Saved <b>{saved}</b>, most likely in your Downloads folder. Now email it to your team lead.</p>
        <div className="row-actions"><button type="button" className="primary" onClick={onClose}>Close</button></div>
      </Modal>
    );
  }
  return (
    <Modal label="Send status to HQ" onClose={onClose}>
      <h2>Send Status to HQ</h2>
      <p>This makes a locked file that only your team lead’s HQ can open. Save it, then email it.</p>
      <section className="card status-in">
        <h3>In the file</h3>
        <ul><li>Your provider names, clinics and payers</li><li>What there is to do, days waiting and due dates</li><li>Documents that are missing or expiring</li><li>Possible exclusion matches still to look at</li></ul>
      </section>
      <section className="card status-in">
        <h3>Never in the file</h3>
        <ul><li>Social Security numbers, birth dates and passwords</li><li>License, DEA, NPI and Tax ID numbers</li><li>PDFs and call notes</li></ul>
      </section>
      <p className="hint">{providers} provider{providers === 1 ? '' : 's'} · sending as {invite.name} · {last ? `last sent ${fmtDate(last)}` : 'not sent yet'}{' '}
        <button type="button" className="quiet" onClick={() => void db.meta.delete(INVITE)}>Use another code</button></p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={() => void send(invite)}>{busy ? 'Working…' : 'Save Status File'}</button>
      </div>
    </Modal>
  );
}
