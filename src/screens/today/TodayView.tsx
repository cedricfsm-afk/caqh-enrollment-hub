import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { useRemembered } from '../../ui/remember';
import { useUsername } from '../../core/db/username';
import { db } from '../../core/db/db';
import { fmtDate, todayIso } from '../../core/model/dates';
import { collectExpirations } from '../../credentialing/expirations/items';
import { loadRenewals } from '../../credentialing/expirations/store';
import { FollowUpDialog } from '../../credentialing/enrollments/FollowUpDialog';
import { ExclusionDialog } from '../../credentialing/checks/ExclusionDialog';
import { RevalidationDialog } from '../../credentialing/checks/RevalidationDialog';
import { OIG, checkState } from '../../credentialing/checks/exclusions';
import { directoryRows } from '../payers/directory';
import { REVAL_META } from '../../credentialing/checks/revalidation';
import { daysUntil } from '../../credentialing/readiness/engine';
import { TASK_TYPES, todayTasks, type Task, type TaskType } from '../../credentialing/tasks/items';
import { loadOwnTasks, removeOwnTask, saveOwnTask, type OwnTask } from '../../credentialing/tasks/own';
import { PlusIcon } from '../../ui/icons';
import { CardTitle } from '../../ui/topics';
import { LicenseCheckDialog } from '../../credentialing/verification/LicenseCheckDialog';
import { licenseCheckRows } from '../../credentialing/verification/items';
import { TaskDialog } from './TaskDialog';

export interface OpenTarget { providerId?: string; locationId?: string; payerId?: string }

/** Everything the list needs, live. Shared with the count on the tab. */
export function useTodayTasks(): Task[] | undefined {
  return useLiveQuery(async () => {
    const [assignments, own, providers, locations, enrollments, payers, renewals] = await Promise.all([
      db.assignments.toArray(), loadOwnTasks(),
      db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray(), db.payers.toArray(), loadRenewals(),
    ]);
    return todayTasks({ providers, locations, enrollments, payers, renewals, assignments, own, expirations: collectExpirations(providers, locations, enrollments, todayIso(), payers) });
  }, []);
}

export function TodayView({ tasks, onOpen, onPayers }: { tasks: Task[] | undefined; onOpen: (t: OpenTarget) => void; /** Opens a list on the Payers tab. */ onPayers?: (tab: 'directory' | 'changes') => void }) {
  const [type, setType] = useRemembered<TaskType | ''>('today.type', '');
  const [owner, setOwner] = useRemembered('today.owner', '');
  const [q, setQ] = useRemembered('today.q', '');
  const [log, setLog] = useState<Task | null>(null);
  const [check, setCheck] = useState<null | 'exclusions' | 'medicare' | 'licenses'>(null);
  const [editing, setEditing] = useState<OwnTask | 'new' | null>(null);
  const [done, setDone] = useState<OwnTask | null>(null);
  const own = useLiveQuery(loadOwnTasks, []) ?? [];
  const today = todayIso();
  const username = useUsername();
  const extra = useLiveQuery(async () => {
    const [providers, locationList, enrollments, payers] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray(), db.payers.toArray()]);
    const directory = directoryRows({ providers, locations: locationList, enrollments, payers }, today);
    const medicare = enrollments.filter((e) => e.payer_id === 'medicare').length;
    const licenses = licenseCheckRows(providers, today);
    return { providers, licenses: { all: licenses.length, due: licenses.filter((r) => r.due).length }, oig: checkState(providers, OIG, today), medicare, reval: ((await db.meta.get(REVAL_META))?.value as string | undefined) ?? '', directory: { all: directory.length, due: directory.filter((r) => r.isDue).length } };
  }, [today]);
  const target = useLiveQuery(async () => {
    if (!log?.payer_id || !log.provider_id || !log.location_id) return null;
    const [e, payer] = await Promise.all([db.enrollments.get([log.provider_id, log.location_id, log.payer_id]), db.payers.get(log.payer_id)]);
    return e && payer ? { e, payer } : null;
  }, [log?.id]);
  const owners = useMemo(() => [...new Set((tasks ?? []).map((t) => t.owner.trim()).filter(Boolean))].sort(), [tasks]);
  if (!tasks || !extra) return null;
  const needle = q.trim().toLowerCase();
  const base = tasks.filter((t) => (!owner || t.owner.trim() === owner) && (!needle || `${t.who} ${t.what} ${t.where}`.toLowerCase().includes(needle)));
  const shown = base.filter((t) => !type || t.type === type);
  const now = shown.filter((t) => t.when === 'now'), soon = shown.filter((t) => t.when === 'soon');
  const count = (x: TaskType) => base.filter((t) => t.type === x).length;
  const revalDue = extra.medicare > 0 && (!extra.reval || daysUntil(extra.reval, today) < -31);

  const finish = (o: OwnTask) => void removeOwnTask(o.id).then(() => setDone(o));
  const ownActions = (o: OwnTask) => (
    <>
      <button type="button" aria-label={`Done: ${o.text}`} onClick={() => finish(o)}>Done</button>
      <button type="button" className="quiet" aria-label={`Edit task: ${o.text}`} onClick={() => setEditing(o)}>Edit</button>
    </>
  );
  // Own tasks further off than the lists above reach.
  const later = own.filter((o) => !tasks.some((t) => t.id === `own|${o.id}`)).sort((a, b) => a.due.localeCompare(b.due));
  const act = (t: Task) => {
    if (t.type === 'Exclusion match') return <button type="button" onClick={() => setCheck('exclusions')}>Look at match</button>;
    if (t.type === 'Report change') return <button type="button" aria-label={`See who to tell about ${t.who}`} onClick={() => onPayers?.('changes')}>See who to tell</button>;
    const mine = own.find((o) => t.id === `own|${o.id}`);
    if (mine) return ownActions(mine);
    return (
      <>
        {t.payer_id && t.type !== 'Send packet' && t.type !== 'Finish record' && t.type !== 'Payer renewal' && <button type="button" aria-label={`Log follow-up for ${t.who}, ${t.what}`} onClick={() => setLog(t)}>Log follow-up</button>}
        <button type="button" className="quiet" aria-label={`Open ${t.who}, ${t.what}`}
          onClick={() => onOpen({ providerId: t.provider_id ?? undefined, locationId: t.location_id ?? undefined, payerId: t.payer_id ?? undefined })}>Open</button>
      </>
    );
  };
  const table = (label: string, list: Task[]) => (
    <table aria-label={label} className="task-table">
      <thead><tr><th>To do</th><th>Provider / group</th><th>Payer or credential</th><th>Why</th><th>With payer</th><th>Due</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{list.map((t) => (
        <tr key={t.id}>
          <td><b>{t.type}</b></td><td>{t.who}</td><td>{t.what}{t.where && <span className="sub"> {t.where}</span>}</td><td>{t.why}</td>
          <td>{t.waiting === null ? '' : `${t.waiting} day${t.waiting === 1 ? '' : 's'}`}</td>
          <td>{t.due ? <span className={t.due < today ? 'late' : ''}>{fmtDate(t.due)}</span> : 'Now'}</td>
          <td className="cell-end">{act(t)}</td>
        </tr>
      ))}</tbody>
    </table>
  );
  return (
    <section className="today" aria-label="Today">
      <header className="exp-head">
        <h2>Today</h2>
        <span className="hint">{username && `Hello, ${username} · `}{fmtDate(today)} · what needs you, across every provider</span>
        <button type="button" className="add-task" onClick={() => setEditing('new')}><PlusIcon />Add a task</button>
      </header>
      {tasks.length > 0 && (
        <div className="exp-filters">
          <div className="seg wrap" role="group" aria-label="Type of work">
            <button type="button" aria-pressed={!type} onClick={() => setType('')}>All ({base.length})</button>
            {TASK_TYPES.filter((x) => count(x) || type === x).map((x) => <button key={x} type="button" aria-pressed={type === x} onClick={() => setType(type === x ? '' : x)}>{x} ({count(x)})</button>)}
          </div>
          {owners.length > 0 && <label>Owner<select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Everyone</option>{owners.map((o) => <option key={o}>{o}</option>)}</select></label>}
          <label>Search<input type="search" value={q} placeholder="Provider, payer…" onChange={(e) => setQ(e.target.value)} /></label>
        </div>
      )}
      <section className={now.length ? 'card do-now' : 'card'} aria-label="Do now">
        <h3>Do now <span className="muted">({now.length})</span></h3>
        {now.length ? table('Do now', now) : (
          <p className="empty">{!extra.providers.length ? 'Nothing here yet. Add providers and enrollments, and the work that needs you shows up in this list.' : tasks.length !== shown.length ? 'Nothing matches these filters.' : 'All caught up. Nothing needs you today.'}</p>
        )}
      </section>
      {soon.length > 0 && <section className="card" aria-label="Next 7 days"><h3>Next 7 days <span className="muted">({soon.length})</span></h3>{table('Next 7 days', soon)}</section>}
      {later.length > 0 && (
        <section className="card" aria-label="My later tasks">
          <h3>My later tasks <span className="muted">({later.length})</span></h3>
          <table aria-label="My later tasks" className="own-later">
            <tbody>{later.map((o) => <tr key={o.id}><td>{fmtDate(o.due)}</td><td>{o.text}</td><td className="cell-end">{ownActions(o)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {done && <p className="hint" role="status">Done: {done.text}. <button type="button" className="link" onClick={() => { void saveOwnTask(done); setDone(null); }}>Undo</button></p>}
      {extra.providers.length > 0 && (
        <section className="card monthly" aria-label="Monthly checks">
          <CardTitle title="Monthly checks" />
          <div className="monthly-row">
            <span><b>Exclusion check</b><span className="hint">{!extra.oig.last ? 'Not done yet' : extra.oig.due ? `Due. ${extra.oig.unchecked} provider${extra.oig.unchecked === 1 ? '' : 's'} not checked in the last month` : `Done. Everyone checked since ${fmtDate(extra.oig.last)}`}</span></span>
            <span className={extra.oig.due ? 'badge warn' : 'badge ok'}>{extra.oig.due ? 'Due' : 'Done'}</span>
            <button type="button" onClick={() => setCheck('exclusions')}>Run check</button>
          </div>
          {extra.licenses.all > 0 && (
            <div className="monthly-row">
              <span><b>License check</b><span className="hint">{extra.licenses.due ? `${extra.licenses.due} of ${extra.licenses.all} not looked up in the last month` : `All ${extra.licenses.all} looked up in the last month`}</span></span>
              <span className={extra.licenses.due ? 'badge warn' : 'badge ok'}>{extra.licenses.due ? 'Due' : 'Done'}</span>
              <button type="button" onClick={() => setCheck('licenses')}>Check licenses</button>
            </div>
          )}
          {extra.directory.all > 0 && onPayers && (
            <div className="monthly-row">
              <span><b>Payer directories</b><span className="hint">{extra.directory.due ? `${extra.directory.due} of ${extra.directory.all} to look up. Health plans want this every 90 days` : `All ${extra.directory.all} checked in time`}</span></span>
              <span className={extra.directory.due ? 'badge warn' : 'badge ok'}>{extra.directory.due ? 'Due' : 'Done'}</span>
              <button type="button" onClick={() => onPayers('directory')}>Open list</button>
            </div>
          )}
          {extra.medicare > 0 && (
            <div className="monthly-row">
              <span><b>Medicare due dates</b><span className="hint">{extra.reval ? `Last read ${fmtDate(extra.reval)}` : 'Not read yet. Medicare renewal dates are estimates until then'}</span></span>
              <span className={revalDue ? 'badge warn' : 'badge ok'}>{revalDue ? 'Due' : 'Done'}</span>
              <button type="button" onClick={() => setCheck('medicare')}>Update dates</button>
            </div>
          )}
        </section>
      )}
      {editing && <TaskDialog task={editing === 'new' ? null : editing} providers={extra.providers} onClose={() => setEditing(null)} />}
      {log && target && <FollowUpDialog key={log.id} enrollment={target.e} payer={target.payer} who={log.who} where={log.where} onClose={() => setLog(null)} />}
      {check === 'exclusions' && <ExclusionDialog onClose={() => setCheck(null)} />}
      {check === 'licenses' && <LicenseCheckDialog onClose={() => setCheck(null)} />}
      {check === 'medicare' && <RevalidationDialog onClose={() => setCheck(null)} />}
    </section>
  );
}
