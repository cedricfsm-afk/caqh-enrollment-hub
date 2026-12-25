import { useRef, useState } from 'react';
import { db } from '../../core/db/db';
import { fmtDate } from '../../core/model/dates';
import { Modal } from '../../ui/Modal';
import { ExternalIcon } from '../../ui/icons';
import { ListError } from './exclusions';
import { planRevalidation, saveRevalidation, type RevalPlan } from './revalidation';

export const CMS_LIST = 'https://data.cms.gov/provider-characteristics/medicare-provider-supplier-enrollment/revalidation-due-date-list';

/** Reads Medicare revalidation due dates from CMS's own list, shows them, then saves the ticked ones. */
export function RevalidationDialog({ onClose }: { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [plan, setPlan] = useState<RevalPlan | null>(null);
  const [name, setName] = useState('');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const read = async (file: File) => {
    setBusy(0); setError(''); setPlan(null);
    try {
      const [providers, locations, enrollments] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray()]);
      let shown = 0;
      const p = await planRevalidation(file, { providers, locations, enrollments }, (d) => { if (d - shown > 0.04) { shown = d; setBusy(d); } });
      setPlan(p); setName(file.name); setOff(new Set(p.changes.filter((c) => c.stale).map((c) => c.id)));
    } catch (e) {
      setError(e instanceof ListError ? e.message : 'This file could not be read as a CSV. Download it again. If it is a .zip, open it first.');
    }
    setBusy(null);
  };
  const picked = plan?.changes.filter((c) => !off.has(c.id)) ?? [];
  return (
    <Modal label="Medicare due dates" onClose={onClose} className="wide">
      <h2>Medicare due dates</h2>
      <p>CMS lists when each provider and group must revalidate. Download the list as CSV, then choose it here. It is read on this computer and nothing is sent.</p>
      <p><a href={CMS_LIST} target="_blank" rel="noopener noreferrer">CMS revalidation list <ExternalIcon /></a> <span className="hint">CMS posts dates about 7 months ahead.</span></p>
      <div className="row-actions start">
        <button type="button" className={plan?.changes.length ? '' : 'primary'} aria-disabled={busy !== null} onClick={() => { if (busy === null) input.current?.click(); }}>Choose downloaded file</button>
        <input ref={input} type="file" accept=".csv,text/csv" hidden aria-label="Revalidation list file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
        {busy !== null && <span role="status">Reading… {Math.round(busy * 100)}%</span>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {plan && (
        <>
          <p role="status">Read {plan.rows.toLocaleString('en-US')} rows. {plan.matched} of your NPIs are on the list. {plan.changes.length ? 'Check the dates, then save.' : 'No dates to change.'}{plan.tbd > 0 && ` CMS has not set a date yet for ${plan.tbd}.`}</p>
          {plan.changes.length > 0 && (
            <table aria-label="Due dates found">
              <thead><tr><th>Save</th><th>Provider / group</th><th>Location</th><th>State</th><th>Now</th><th>CMS date</th></tr></thead>
              <tbody>{plan.changes.map((c) => (
                <tr key={c.id}>
                  <td><input type="checkbox" aria-label={`Save the date for ${c.who}, ${c.where}`} checked={!off.has(c.id)} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} /></td>
                  <td>{c.who}{c.kind === 'group' && <span className="hint"> (group)</span>}</td><td>{c.where}</td><td>{c.state}</td><td>{c.before ? fmtDate(c.before) : 'None'}</td>
                  <td>{fmtDate(c.after)}{c.stale && <span className="hint"> Long past, so it may already be done</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
      <div className="row-actions">
        <button type="button" onClick={onClose}>{plan?.changes.length ? 'Cancel' : 'Close'}</button>
        {plan && plan.changes.length > 0 && <button type="button" className="primary" onClick={() => void saveRevalidation(picked, name).then(onClose)}>Save {picked.length} date{picked.length === 1 ? '' : 's'}</button>}
        {plan && !plan.changes.length && plan.matched > 0 && <button type="button" className="primary" onClick={() => void saveRevalidation([], name).then(onClose)}>Mark as checked</button>}
      </div>
    </Modal>
  );
}
