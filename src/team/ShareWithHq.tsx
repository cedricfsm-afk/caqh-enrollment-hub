import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef } from 'react';
import { loadStatus } from './build-status';
import { answerShare, loadShare, putOwnSealed, sameWork } from './own-status';
import { sealStatus, type StatusPayload } from './status-file';

/** While the app is open and unlocked, keeps the status for Admin HQ in this browser current. Nothing runs without a yes. */
export function useShareWithHq(): void {
  const share = useLiveQuery(loadShare, []);
  const hq = share?.answer === 'yes' ? share.hq : '';
  const status = useLiveQuery(async () => (hq ? loadStatus('me') : null), [hq]);
  const sent = useRef<{ hq: string; status: StatusPayload } | null>(null);
  useEffect(() => {
    if (!hq) { sent.current = null; return; }
    if (!status || (sent.current?.hq === hq && sameWork(sent.current.status, status))) return;
    let alive = true;
    void sealStatus(status, hq).then(async (sealed) => {
      if (!alive) return; // a newer status is on its way
      await putOwnSealed(hq, sealed);
      sent.current = { hq, status };
    }).catch(() => undefined); // tried again with the next change or unlock
    return () => { alive = false; };
  }, [hq, status]);
}

/** Asks once, when someone has set up Admin HQ in this browser. */
export function HqShareNotice() {
  const share = useLiveQuery(loadShare, []);
  if (share?.answer !== 'ask') return null;
  return (
    <div className="notice backup-banner" role="status" aria-label="Show work in HQ">
      <span><b>Show your work in ProviderKeep HQ?</b> HQ was set up in this browser. It would see provider names, payers, due dates and missing documents, never ID numbers. If you did not set up HQ, choose No.</span>
      <button type="button" className="primary" onClick={() => void answerShare(share.hq, true)}>Show in HQ</button>
      <button type="button" onClick={() => void answerShare(share.hq, false)}>No</button>
    </div>
  );
}

/** Settings: changes the answer later. Hidden when there is no HQ in this browser. */
export function HqShareSetting() {
  const share = useLiveQuery(loadShare, []);
  if (!share) return null;
  const on = share.answer === 'yes';
  return (
    <p>{on ? 'Your work shows in ProviderKeep HQ in this browser.' : 'Your work does not show in ProviderKeep HQ in this browser.'}{' '}
      <button type="button" onClick={() => void answerShare(share.hq, !on)}>{on ? 'Stop showing it' : 'Show in HQ'}</button></p>
  );
}
