import { locationName, providerName } from '../../core/model/names';
import { loadChecklistEdits } from '../../credentialing/checklists/store';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../../core/db/db';
import { collectExpirations, collectMissingDocs } from '../../credentialing/expirations/items';
import { todayIso } from '../../core/model/dates';
import { isTerminated } from '../../core/model/types';
import { loadReadinessIndex } from '../../credentialing/readiness/batch';
import { downloadBytes } from '../../ui/download';
import { REPORT_COLUMNS, buildReport, reportFileName, type ReportScope } from './status';
import { EmailReport } from './EmailReport';
import { recipients } from './email';
import { reportPdf } from './pdf';
import { reportXlsx } from './xlsx';

/** Where every enrollment stands, for one client, as an email message, a PDF or an Excel file. */
export function StatusReport() {
  const today = todayIso();
  const data = useLiveQuery(async () => {
    const [providers, locations, enrollments, payers, assignments, readiness, checklists] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray(), db.payers.toArray(), db.assignments.toArray(), loadReadinessIndex(), loadChecklistEdits()]);
    return { providers, locations, enrollments, payers, assignments, items: [...collectExpirations(providers, locations, enrollments, today, payers), ...collectMissingDocs(providers, locations, enrollments, readiness, checklists)] };
  }, [today]);
  const [kind, setKind] = useState<ReportScope['kind']>('location');
  const [picked, setPicked] = useState('');
  const [needs, setNeeds] = useState(true);
  const [notes, setNotes] = useState(false);
  const [msg, setMsg] = useState('');
  const [emailing, setEmailing] = useState(false);
  const choices = useMemo(() => (!data ? [] : kind === 'location'
    ? data.locations.map((l) => ({ id: l.location_id, name: `${locationName(l)}${isTerminated(l) ? ' (terminated)' : ''}` }))
    : data.providers.filter((p) => !isTerminated(p)).map((p) => ({ id: p.provider_id, name: providerName(p) }))).sort((a, b) => a.name.localeCompare(b.name)), [data, kind]);
  const id = choices.some((c) => c.id === picked) ? picked : choices[0]?.id ?? '';
  const report = useMemo(() => (data && id ? buildReport(data, { kind, id }, { needs, notes }, today) : null), [data, kind, id, needs, notes, today]);
  // The email always knows what is needed: its follow-up version is only that.
  const emailReport = useMemo(() => (emailing && data && id ? buildReport(data, { kind, id }, { needs: true, notes }, today) : null), [emailing, data, kind, id, notes, today]);
  if (!data) return null;
  const save = async (ext: 'pdf' | 'xlsx') => {
    if (!report) return '';
    const name = reportFileName(report, ext);
    try {
      downloadBytes(ext === 'pdf' ? await reportPdf(report) : await reportXlsx(report), name, ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return `Saved ${name}.`;
    } catch { return 'The file could not be made. Nothing was saved.'; }
  };
  const rows = report?.sections.reduce((n, s) => n + s.rows.length, 0) ?? 0;
  return (
    <div className="roster-panel status-report">
      <div className="export-controls">
        <label className="stack">Report for<select value={kind} onChange={(e) => { setKind(e.target.value as ReportScope['kind']); setMsg(''); }}><option value="location">A facility/group</option><option value="provider">A provider</option></select></label>
        <label className="stack">{kind === 'location' ? 'Facility/Group Name' : 'Provider'}<select value={id} disabled={!choices.length} onChange={(e) => { setPicked(e.target.value); setMsg(''); }}>
          {!choices.length && <option value="">None yet</option>}{choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="inline"><input type="checkbox" checked={needs} onChange={(e) => setNeeds(e.target.checked)} /> List what is still needed</label>
        <label className="inline"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Include follow-up notes</label>
      </div>
      {notes && <p className="hint">Your client will read the last note on each line. Check them below first.</p>}
      {!report || !rows ? <p className="empty">No enrollments here yet. Tick payers for a provider in Provider Info first.</p> : (
        <>
          <p className="report-counts">{report.counts.filter((c) => c.n).map((c) => <span key={c.label} className="badge">{c.label}: {c.n}</span>)}</p>
          {report.sections.map((s) => (
            <section key={s.name + s.npi} className="card" aria-label={s.name}>
              <h3>{s.name}</h3>
              <div className="roster-preview" tabIndex={0} role="group" aria-label={`${s.name}: enrollments (scroll)`}><table>
                <thead><tr>{REPORT_COLUMNS.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{s.rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{c}</td>)}</tr>)}</tbody>
              </table></div>
              {s.needs.length > 0 && <><h4>What we need from you</h4><ul>{s.needs.map((n) => <li key={n}>{n}</li>)}</ul></>}
            </section>
          ))}
          {report.groupNeeds.length > 0 && <section className="card" aria-label="Needed for the group"><h3>What we need for the group</h3><ul>{report.groupNeeds.map((n) => <li key={n}>{n}</li>)}</ul></section>}
        </>
      )}
      <div className="row-actions">
        <span className="hint" role="status">{msg || 'No SSN, birth date or license numbers in this report.'}</span>
        <button type="button" disabled={!rows} onClick={() => void save('xlsx').then(setMsg)}>Download Excel</button>
        <button type="button" disabled={!rows} onClick={() => void save('pdf').then(setMsg)}>Download PDF</button>
        <button type="button" className="primary" disabled={!rows} onClick={() => setEmailing(true)}>Email report</button>
      </div>
      {emailReport && (
        <EmailReport report={emailReport} sameLocation={kind === 'location'} people={recipients({ kind, id }, data.providers, data.locations, data.assignments)}
          onPdf={() => save('pdf')} onClose={() => setEmailing(false)} />
      )}
    </div>
  );
}
