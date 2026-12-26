import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { useUsername } from '../../core/db/username';
import { fmtDate, todayIso } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import { providerName } from '../../core/model/names';
import { ExternalIcon } from '../../ui/icons';
import { Modal } from '../../ui/Modal';
import { licenseCheckRows, type LicenseCheckRow } from './items';
import { patchChecks } from './store';

/** Once a month: look up each license, then mark it. Each mark lands in the provider's verification log. */
export function LicenseCheckDialog({ onClose }: { onClose: () => void }) {
  const today = todayIso();
  const by = useUsername() ?? '';
  const rows = useLiveQuery(async () => licenseCheckRows(await db.providers.toArray(), today), [today]);
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!rows) return null;
  const due = rows.filter((r) => r.due);
  const picked = due.filter((r) => ticked.includes(r.key));
  const mark = async (list: LicenseCheckRow[]) => {
    setBusy(true);
    for (const r of list) {
      await patchChecks(r.provider.provider_id, (l) => [{ id: newId(), item: r.item.id, label: r.item.label, source: r.item.source, verified_on: today, result: 'Verified', by, note: 'Monthly license check' }, ...l]);
    }
    setTicked([]);
    setBusy(false);
  };
  return (
    <Modal label="License check" onClose={onClose} className="wide">
      <h2>License check</h2>
      <p className="hint">Look up each license on the board&rsquo;s own site. Mark it only when it is active with no new action. If something is wrong, log it on the provider&rsquo;s Verification log instead. Nothing is looked up for you.</p>
      {due.length ? (
        <table aria-label="Licenses to look up">
          <thead><tr><th><input type="checkbox" aria-label="Tick all" checked={due.every((r) => ticked.includes(r.key))} onChange={(e) => setTicked(e.target.checked ? due.map((r) => r.key) : [])} /></th><th>Provider</th><th>License</th><th>Where to look</th><th>Last check</th></tr></thead>
          <tbody>{due.map((r) => (
            <tr key={r.key}>
              <td><input type="checkbox" aria-label={`Tick ${providerName(r.provider)}, ${r.item.label}`} checked={ticked.includes(r.key)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, r.key] : t.filter((k) => k !== r.key)))} /></td>
              <td>{providerName(r.provider)}</td><td>{r.item.label}</td>
              <td>{r.item.url ? <a href={r.item.url} target="_blank" rel="noopener noreferrer" title="Opens in a new tab. Nothing is sent from this app.">{r.item.source} <ExternalIcon /></a> : r.item.source}</td>
              <td>{r.last ? fmtDate(r.last) : 'Never'}{r.problem && <span className="badge bad"> Problem found</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="empty">{rows.length ? `All ${rows.length} licenses were looked up in the last month.` : 'No licenses on file yet.'}</p>}
      <div className="row-actions">
        <button type="button" onClick={onClose}>Close</button>
        {due.length > 0 && <button type="button" className="primary" disabled={!picked.length || busy} onClick={() => void mark(picked)}>Mark {picked.length || ''} active today</button>}
      </div>
    </Modal>
  );
}
