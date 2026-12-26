import { useState } from 'react';
import type { Snapshot } from '../../core/db/snapshot';
import { fmtDate } from '../../core/model/dates';
import { changeRows, type ChangeRow } from '../../credentialing/changes/rules';
import { ReportChangeDialog } from '../../credentialing/changes/ReportChangeDialog';
import { patchNotice, removeChange } from '../../credentialing/changes/store';
import { DateInput } from '../../ui/DateInput';
import { PlusIcon } from '../../ui/icons';
import { EmptyState } from '../../ui/topics';

function ChangeCard({ row, today }: { row: ChangeRow; today: string }) {
  const { change: c } = row;
  return (
    <section className="card change-card" aria-label={`${row.label}, ${row.who}`}>
      <div className="change-head">
        <h3>{row.label}<span className="sub">{row.who}, {fmtDate(c.happened_on)}</span></h3>
        <span className={!row.due ? 'badge ok' : row.due < today ? 'badge bad' : 'badge warn'}>{row.due ? `${row.pending.length} left to tell` : 'Everyone told'}</span>
        <button type="button" className="quiet" aria-label={`Remove ${row.label}, ${row.who}`} title="The Audit Log can bring it back" onClick={() => void removeChange(row, c.id)}>Remove</button>
      </div>
      <p className="change-what">{c.what}</p>
      <table aria-label={`Who to tell: ${row.label}, ${row.who}`}>
        <thead><tr><th>Tell</th><th>By</th><th>Told on</th><th>Reference or note</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{c.notices.map((n) => (
          <tr key={n.id}>
            <th scope="row">{n.name}</th>
            <td>{n.told_on ? fmtDate(n.due) : <span className={n.due < today ? 'late' : ''}>{fmtDate(n.due)}{n.due < today && ', late'}</span>}</td>
            <td><DateInput value={n.told_on} aria-label={`${n.name} told on`} onChange={(v) => void patchNotice(row, c.id, n.id, { told_on: v })} /></td>
            <td><input key={n.reference} defaultValue={n.reference} aria-label={`${n.name} reference`} onBlur={(e) => { if (e.target.value !== n.reference) void patchNotice(row, c.id, n.id, { reference: e.target.value }); }} /></td>
            <td className="cell-end">{!n.told_on && <button type="button" aria-label={`${n.name} told today`} onClick={() => void patchNotice(row, c.id, n.id, { told_on: today })}>Told today</button>}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

/** Every tracked change, with who still has to hear about it. */
export function Changes({ data, today }: { data: Snapshot; today: string }) {
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const rows = changeRows(data.providers, data.locations);
  const open = rows.filter((r) => r.due), done = rows.filter((r) => !r.due);
  const add = <button type="button" className="primary" onClick={() => setAdding(true)}><PlusIcon />Report a change</button>;
  return (
    <>
      {rows.length ? <div className="exp-filters">{add}</div> : (
        <EmptyState icon="pen" title="No changes to report" actions={add}>When you edit a facility’s address, owner, name or Tax ID, the app offers to list who must be told. You can also add a change here.</EmptyState>
      )}
      {open.map((r) => <ChangeCard key={r.change.id} row={r} today={today} />)}
      {done.length > 0 && <button type="button" className="quiet more-done" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>{showDone ? 'Hide finished' : `Show finished (${done.length})`}</button>}
      {showDone && done.map((r) => <ChangeCard key={r.change.id} row={r} today={today} />)}
      {adding && <ReportChangeDialog onClose={() => setAdding(false)} />}
    </>
  );
}
