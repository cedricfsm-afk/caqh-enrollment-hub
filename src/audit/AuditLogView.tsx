import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db/db';
import type { AuditEntry } from '../model/types';
import {
  AUDIT_WARN_AT, PRUNE_DAYS, auditCsv, auditCsvFileName, laterChanges, pruneOlderThan, revertBlocker, revertEntry, showValue,
} from './audit';

const ENTITY_LABELS: Record<string, string> = {
  providers: 'Provider', locations: 'Location', assignments: 'Assignment', enrollments: 'Enrollment', payers: 'Payer',
  roster: 'Roster', pdf_form: 'PDF form',
};

function download(text: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Diff({ e }: { e: AuditEntry }) {
  if (e.changes.length) {
    return (
      <table className="audit-diff">
        <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
          {e.changes.map((c, i) => (
            <tr key={i}>
              <td>{c.field}</td>
              <td className="diff-before">{showValue(c.field, c.before) || <i>blank</i>}</td>
              <td className="diff-after">{showValue(c.field, c.after) || <i>blank</i>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (e.snapshot_before && typeof e.snapshot_before === 'object') {
    const rows = Object.entries(e.snapshot_before as Record<string, unknown>).filter(([, v]) => v !== '' && v !== null && !(Array.isArray(v) && !v.length));
    return (
      <table className="audit-diff">
        <thead><tr><th>Field</th><th>Before (deleted)</th></tr></thead>
        <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="diff-before">{showValue(k, v)}</td></tr>)}</tbody>
      </table>
    );
  }
  return <p className="hint">{e.action_type === 'CREATE' ? 'New record. Revert deletes it.' : 'No field changes recorded.'}</p>;
}

export function AuditLogView({ onBack }: { onBack: () => void }) {
  const entries = useLiveQuery(() => db.audit_log.orderBy('timestamp').reverse().toArray(), []) ?? [];
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [msg, setMsg] = useState('');

  const q = filter.trim().toLowerCase();
  const shown = q ? entries.filter((e) => `${e.action_type} ${e.entity_label} ${e.entity_type}`.toLowerCase().includes(q)) : entries;
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const revert = async (e: AuditEntry) => {
    const r = await revertEntry(e.log_id);
    if (!r.ok) return setMsg(r.error);
    setMsg([
      r.changed ? `Reverted ${e.entity_label || e.entity_id}.` : 'Nothing to change: the record already matches.',
      r.ssnKept ? 'SSN is never stored in the log, so the current SSN was kept.' : '',
      r.readiness ? `Readiness now: ${r.readiness}.` : '',
    ].filter(Boolean).join(' '));
  };
  const prune = async () => setMsg(`Pruned ${await pruneOlderThan()} entries older than ${PRUNE_DAYS} days.`);

  return (
    <section className="audit-view" aria-label="Audit log">
      <div className="row-actions">
        <button type="button" onClick={onBack}>← Back</button>
        <h2>Audit Log</h2>
        <span className="hint">{entries.length} entries</span>
        <input type="search" placeholder="Filter by action or name" aria-label="Filter audit log" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" onClick={() => void prune()}>Prune Older Than {PRUNE_DAYS} Days</button>
        <button type="button" onClick={() => download(auditCsv(entries), auditCsvFileName(new Date()))}>Export Audit Log CSV</button>
      </div>
      {entries.length > AUDIT_WARN_AT && (
        <p className="backup-banner" role="alert">The log has {entries.length} entries (over {AUDIT_WARN_AT}). Export it to CSV, then prune old entries.</p>
      )}
      {msg && <p role="status">{msg}</p>}
      <ul className="audit-list">
        {shown.map((e) => {
          const blocked = revertBlocker(e);
          const later = blocked ? 0 : laterChanges(e, entries);
          return (
            <li key={e.log_id} className={e.reverted ? 'reverted' : ''}>
              <button type="button" className="audit-row" aria-expanded={open.has(e.log_id)} onClick={() => toggle(e.log_id)}>
                <span className="audit-ts">{new Date(e.timestamp).toLocaleString()}</span>
                <span className={`audit-action a-${e.action_type.toLowerCase()}`}>{e.action_type}</span>
                <span>{ENTITY_LABELS[e.entity_type] ?? e.entity_type}: {e.entity_label || e.entity_id}</span>
                <span className="hint">{e.source}{e.changes.length ? `, ${e.changes.length} field${e.changes.length === 1 ? '' : 's'}` : ''}{e.reverted ? ', reverted' : ''}</span>
              </button>
              {open.has(e.log_id) && (
                <div className="audit-detail">
                  <Diff e={e} />
                  {!blocked && (
                    <p>
                      <button type="button" onClick={() => void revert(e)}>Revert</button>
                      {later > 0 && <span className="warning"> {later} later change{later === 1 ? '' : 's'} to this record will also be undone.</span>}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className="empty">No entries.</p>}
    </section>
  );
}
