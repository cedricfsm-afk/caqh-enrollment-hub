import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { db } from '../../core/db/db';
import { fmtDate } from '../../core/model/dates';
import { Modal } from '../../ui/Modal';
import { ExternalIcon } from '../../ui/icons';
import { ListError, OIG, SAM, checkState, decideMatch, openMatches, runExclusionCheck, type CheckResult } from './exclusions';

export const OIG_DOWNLOAD = 'https://oig.hhs.gov/exclusions/exclusions_list.asp';
export const OIG_SEARCH = 'https://exclusions.oig.hhs.gov/';
export const SAM_DOWNLOAD = 'https://sam.gov/data-services/Exclusions';

const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener noreferrer">{children} <ExternalIcon /></a>;

/** Monthly exclusion screening from files the user downloads. Compares on this computer; sends nothing. */
export function ExclusionDialog({ onClose }: { onClose: () => void }) {
  const data = useLiveQuery(async () => ({ providers: await db.providers.toArray(), locations: await db.locations.toArray() }), []);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [done, setDone] = useState<CheckResult | null>(null);
  const [error, setError] = useState('');
  if (!data) return null;
  const open = openMatches(data.providers, data.locations);
  const run = async (file: File) => {
    setBusy(0); setError(''); setDone(null);
    try {
      let shown = 0;
      setDone(await runExclusionCheck(file, (d) => { if (d - shown > 0.04) { shown = d; setBusy(d); } }));
    } catch (e) {
      setError(e instanceof ListError ? e.message : 'This file could not be read as a CSV. Download it again. If it is a .zip, open it first.');
    }
    setBusy(null);
  };
  const line = (list: string) => {
    const s = checkState(data.providers, list);
    return !s.last ? 'Never checked' : s.due ? `Due: ${s.unchecked} provider${s.unchecked === 1 ? '' : 's'} not checked in the last month` : `Up to date, checked ${fmtDate(s.last)}`;
  };
  return (
    <Modal label="Exclusion check" onClose={onClose} className="wide">
      <h2>Exclusion check</h2>
      <p>Checks every active provider, group and owner against the lists of people barred from Medicare and Medicaid. The file is read on this computer and nothing is sent.</p>
      <table>
        <thead><tr><th>List</th><th>Status</th><th>Get the file</th></tr></thead>
        <tbody>
          <tr><th scope="row">{OIG}</th><td>{line(OIG)}</td><td><Out href={OIG_DOWNLOAD}>OIG download page</Out> <span className="hint">Pick the full LEIE database (CSV)</span></td></tr>
          <tr><th scope="row">{SAM}</th><td>{line(SAM)}</td><td><Out href={SAM_DOWNLOAD}>SAM.gov exclusions</Out> <span className="hint">Public extract (CSV)</span></td></tr>
        </tbody>
      </table>
      <p className="hint">A state Medicaid exclusion list works too, if it is a CSV with name columns.</p>
      <div className="row-actions start">
        <button type="button" className="primary" disabled={!data.providers.length} aria-disabled={busy !== null} onClick={() => { if (busy === null) input.current?.click(); }}>Choose downloaded file</button>
        <input ref={input} type="file" accept=".csv,text/csv" hidden aria-label="Exclusion list file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f); }} />
        {!data.providers.length && <span className="hint">Add a provider first.</span>}
        {busy !== null && <span role="status">Checking… {Math.round(busy * 100)}%</span>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p role="status" className="exp-msg">{done.list}: compared {done.rows.toLocaleString('en-US')} rows with {done.providers} provider{done.providers === 1 ? '' : 's'} and {done.groups} location{done.groups === 1 ? '' : 's'}. {done.review ? `${done.review} to look at below.` : 'No new matches.'}</p>}
      {open.length > 0 && (
        <section aria-label="Matches to look at">
          <h3>Matches to look at</h3>
          <p className="hint">A matching name is not proof. Check the SSN or EIN on the <Out href={OIG_SEARCH}>OIG search page</Out> (or SAM.gov), print the result, then record what you found.</p>
          <ul className="match-list">
            {open.map((m) => (
              <li key={m.check.id}>
                <b>{m.name}</b> <span className="hint">{m.check.list}, checked {fmtDate(m.check.checked_on)}</span>
                <ul>{m.check.matches.slice(0, 10).map((x, i) => (
                  <li key={i}>{x.name}{x.dob && ` · born ${fmtDate(x.dob)}`}{x.npi && ` · NPI ${x.npi}`}{x.state && ` · ${x.state}`}{x.type && ` · ${x.type}`}{x.date && ` · since ${fmtDate(x.date)}`} <span className="hint">({x.who}: {x.why})</span></li>
                ))}</ul>
                {m.check.matches.length > 10 && <p className="hint">And {m.check.matches.length - 10} more with this name.</p>}
                <button type="button" aria-label={`${m.name}: not the same person`} onClick={() => void decideMatch(m, 'Not the same person')}>Not the same person</button>{' '}
                <button type="button" className="danger-quiet" aria-label={`${m.name}: confirmed excluded`} onClick={() => void decideMatch(m, 'Excluded')}>Confirmed excluded</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="row-actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
