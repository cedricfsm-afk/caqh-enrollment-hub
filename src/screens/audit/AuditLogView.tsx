import { locationName, providerName } from '../../core/model/names';
import { useRemembered } from '../../ui/remember';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../../core/db/db';
import { fmtDateTime } from '../../core/model/dates';
import type { AuditEntry } from '../../core/model/types';
import {
  AUDIT_WARN_AT, PRUNE_DAYS, auditCsv, auditCsvFileName, changedSinceBatch, countOlderThan, isBatchImport, isBatchPart, laterChanges, pruneOlderThan, revertBatch,
  revertBlocker, revertEntry, showValue,
} from '../../credentialing/audit/audit';

const ENTITY_LABELS: Record<string, string> = {
  providers: 'Provider', locations: 'Location', assignments: 'Assignment', enrollments: 'Enrollment', payers: 'Payer', logins: 'Login', doc_files: 'File',
  roster: 'Roster', pdf_form: 'PDF form', sheet_form: 'Spreadsheet', packet: 'Packet', letter: 'Letter', import_batch: 'Import',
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
    const rows = Object.entries(e.snapshot_before as Record<string, unknown>).filter(([k, v]) => !k.endsWith('_encrypted') && v !== '' && v !== null && !(Array.isArray(v) && !v.length));
    return (
      <table className="audit-diff">
        <thead><tr><th>Field</th><th>Before (deleted)</th></tr></thead>
        <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="diff-before">{showValue(k, v)}</td></tr>)}</tbody>
      </table>
    );
  }
  return <p className="hint">{e.action_type === 'CREATE' ? 'New record. Revert deletes it.' : 'No field changes recorded.'}</p>;
}

const BATCH_SHOWN = 200;

type Names = Map<string, string>;
/** Names for the record IDs in the log. A record deleted since keeps the name the log last had for it. */
function useNames(entries: AuditEntry[]): Names | undefined {
  const live = useLiveQuery(async () => [
    ...(await db.providers.toArray()).map((p) => [p.provider_id, providerName(p)] as const),
    ...(await db.locations.toArray()).map((l) => [l.location_id, locationName(l)] as const),
    ...(await db.payers.toArray()).map((p) => [p.payer_id, p.name] as const),
  ], []);
  return useMemo(() => {
    if (!live) return undefined;
    const names: Names = new Map();
    // Newest first, so the first name found is the latest.
    for (const e of entries) if (NAMED.has(e.entity_type) && e.entity_label && !names.has(e.entity_id)) names.set(e.entity_id, e.entity_label);
    for (const [id, name] of live) names.set(id, name);
    return names;
  }, [live, entries]);
}
const NAMED = new Set(['providers', 'locations', 'payers']);
const byName = (id: string, names: Names) => id.split('|').map((x) => names.get(x) ?? 'Deleted record').join(' · ');
/** An assignment or enrollment is logged by its IDs only: say who, where and which payer instead. */
const entryLabel = (e: AuditEntry, names: Names | undefined): string =>
  (e.entity_type === 'assignments' || e.entity_type === 'enrollments') ? (names ? byName(e.entity_id, names) : '') : e.entity_label || e.entity_id;

/** What a bulk import (or its undo) wrote, by name. */
function BatchRows({ batchId, all, names }: { batchId: string; all: AuditEntry[]; names: Names | undefined }) {
  const parts = all.filter((e) => e.batch_id === batchId && isBatchPart(e)).reverse();
  if (!names) return null;
  return (
    <>
      <table className="audit-diff">
        <thead><tr><th>Record</th><th>What changed</th></tr></thead>
        <tbody>
          {parts.slice(0, BATCH_SHOWN).map((e) => (
            <tr key={e.log_id}>
              <td>{ENTITY_LABELS[e.entity_type]}: {byName(e.entity_id, names)}</td>
              <td>{e.changes.length
                ? e.changes.map((c) => `${c.field}: ${showValue(c.field, c.before) || 'blank'} to ${showValue(c.field, c.after) || 'blank'}`).join('; ')
                : e.snapshot_before ? 'Removed' : 'Added'}{e.reverted ? ' (reverted)' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {parts.length > BATCH_SHOWN && <p className="hint">Showing {BATCH_SHOWN} of {parts.length}. Export the CSV for all of them.</p>}
    </>
  );
}

function BatchDetail({ e, all, names, onUndo }: { e: AuditEntry; all: AuditEntry[]; names: Names | undefined; onUndo: () => void }) {
  const [asking, setAsking] = useState(false);
  const blocked = revertBlocker(e);
  const later = blocked ? 0 : changedSinceBatch(e.batch_id!, all);
  return (
    <>
      {!blocked && (asking ? (
        <div role="alertdialog" aria-label="Confirm undo" className="confirm">
          <p>{later} record{later === 1 ? ' was' : 's were'} changed after this import. Undoing it also loses {later === 1 ? 'that change' : 'those changes'}.</p>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Keep</button>
          <button type="button" onClick={onUndo}>Undo anyway</button>
        </div>
      ) : <p><button type="button" onClick={() => (later ? setAsking(true) : onUndo())}>Undo whole import</button></p>)}
      <BatchRows batchId={e.batch_id!} all={all} names={names} />
    </>
  );
}

const NONE: AuditEntry[] = [];

export function AuditLogView() {
  const entries = useLiveQuery(() => db.audit_log.orderBy('timestamp').reverse().toArray(), []) ?? NONE;
  const names = useNames(entries);
  const [open, setOpen] = useRemembered<Set<string>>('audit.open', new Set());
  const [filter, setFilter] = useRemembered('audit.filter', '');
  const [msg, setMsg] = useState('');

  const q = filter.trim().toLowerCase();
  const shown = q ? entries.filter((e) => `${e.action_type} ${entryLabel(e, names)} ${e.entity_type}`.toLowerCase().includes(q)) : entries.filter((e) => !isBatchPart(e));
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const revert = async (e: AuditEntry) => {
    const r = await revertEntry(e.log_id);
    if (!r.ok) return setMsg(r.error);
    setMsg([
      r.changed ? `Reverted ${entryLabel(e, names)}.` : 'Nothing to change: the record already matches.',
      r.ssnKept ? 'SSN is never stored in the log, so the current SSN was kept.' : '',
      r.loginKept ? 'Usernames and passwords are never stored in the log, so the current ones were kept.' : '',
      r.readiness ? `Readiness now: ${r.readiness}.` : '',
    ].filter(Boolean).join(' '));
  };
  const undoBatch = async (e: AuditEntry) => {
    const r = await revertBatch(e.log_id);
    if (!r.ok) return setMsg(r.error);
    setMsg([
      `Undid the import of ${e.entity_label}.`,
      r.kept ? `${r.kept} record${r.kept === 1 ? ' was' : 's were'} left as is, because newer records use ${r.kept === 1 ? 'it' : 'them'} or the provider or location is gone.` : '',
    ].filter(Boolean).join(' '));
  };
  const [pruning, setPruning] = useState(0);
  const askPrune = async () => {
    const n = await countOlderThan();
    if (!n) return setMsg(`No entries are older than ${PRUNE_DAYS} days.`);
    setMsg('');
    setPruning(n);
  };
  const prune = async () => {
    setPruning(0);
    setMsg(`Pruned ${await pruneOlderThan()} entries older than ${PRUNE_DAYS} days.`);
  };

  return (
    <section className="audit-view" aria-label="Audit log">
      <div className="row-actions">
        <h2>Audit Log</h2>
        <span className="hint">{entries.length} {entries.length === 1 ? 'entry' : 'entries'}</span>
        <input type="search" placeholder="Filter by action or name" aria-label="Filter audit log" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" onClick={() => void askPrune()}>Prune Older Than {PRUNE_DAYS} Days</button>
        <button type="button" onClick={() => download(auditCsv(entries), auditCsvFileName(new Date()))}>Export Audit Log CSV</button>
      </div>
      {pruning > 0 && (
        <div role="alertdialog" aria-label="Confirm prune" className="confirm">
          <p>Delete {pruning} entr{pruning === 1 ? 'y' : 'ies'} older than {PRUNE_DAYS} days? {pruning === 1 ? 'That change' : 'Those changes'} can no longer be reverted, and files removed back then are erased. Export the CSV first if you need a record.</p>
          <button type="button" autoFocus onClick={() => setPruning(0)}>Keep</button>
          <button type="button" className="danger" onClick={() => void prune()}>Prune {pruning}</button>
        </div>
      )}
      {entries.length > AUDIT_WARN_AT && (
        <p className="backup-banner" role="alert">The log has {entries.length} entries (over {AUDIT_WARN_AT}). Export it to CSV, then prune old entries.</p>
      )}
      {msg && <p role="status">{msg}</p>}
      {shown.length > 0 && <ul className="audit-list">
        {shown.map((e) => {
          const blocked = revertBlocker(e);
          const later = blocked || isBatchImport(e) ? 0 : laterChanges(e, entries);
          return (
            <li key={e.log_id} className={e.reverted ? 'reverted' : ''}>
              <button type="button" className="audit-row" aria-expanded={open.has(e.log_id)} onClick={() => toggle(e.log_id)}>
                <span className="audit-ts">{fmtDateTime(e.timestamp)}</span>
                <span className={`audit-action a-${e.action_type.toLowerCase()}`}>{e.action_type}</span>
                <span>{e.action_type === 'EXCLUSION_CHECK' ? 'Check' : ENTITY_LABELS[e.entity_type] ?? e.entity_type}: {entryLabel(e, names)}</span>
                <span className="hint">{e.source}{e.changes.length && !isBatchImport(e) ? `, ${e.changes.length} field${e.changes.length === 1 ? '' : 's'}` : ''}{e.reverted ? ', reverted' : ''}</span>
              </button>
              {open.has(e.log_id) && (
                <div className="audit-detail">
                  {e.batch_id && !isBatchPart(e) ? (
                    <BatchDetail e={e} all={entries} names={names} onUndo={() => void undoBatch(e)} />
                  ) : <Diff e={e} />}
                  {!blocked && !isBatchImport(e) && (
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
      </ul>}
      {!shown.length && <p className="empty">{entries.length ? 'Nothing matches this filter.' : 'Nothing logged yet. Every change you make shows here.'}</p>}
    </section>
  );
}
