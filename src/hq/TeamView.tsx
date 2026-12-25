import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, todayIso } from '../core/model/dates';
import { TASK_TYPES, type TaskType } from '../credentialing/tasks/items';
import { EmptyState } from '../ui/topics';
import { useRemembered } from '../ui/remember';
import { MemberDialog } from './MemberDialog';
import { askApp, loadMembers, loadOwnWork, openStatusFiles, type FileResult, type Member } from './store';
import { lastFile, summarize, teamTasks, type Person } from './team';

export function TeamView() {
  const today = todayIso();
  const members = useLiveQuery(loadMembers, []);
  const mine = useLiveQuery(loadOwnWork, []);
  const own = typeof mine === 'string' ? null : mine;
  useEffect(() => { void askApp().catch(() => undefined); }, []);
  const [show, setShow] = useRemembered<TaskType | 'late' | ''>('hq.show', '');
  const [who, setWho] = useRemembered('hq.who', '');
  const [q, setQ] = useRemembered('hq.q', '');
  const [dialog, setDialog] = useState<Member | 'new' | null>(null);
  const [results, setResults] = useState<FileResult[]>([]);
  const files = useRef<HTMLInputElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const people = useMemo<Person[]>(() => [
    ...(own ? [{ id: 'me', name: own.name, status: own.status, own: true }] : []),
    ...(members ?? []).map((m) => ({ id: m.member_id, name: m.name, status: m.status, own: false })),
  ], [own, members]);
  const tasks = useMemo(() => teamTasks(people, today), [people, today]);
  if (!members || own === undefined) return null;

  const person = people.some((p) => p.id === who) ? who : ''; // a removed person must not leave an empty list
  const needle = q.trim().toLowerCase();
  const hit = (text: string) => !needle || text.toLowerCase().includes(needle);
  const base = tasks.filter((t) => (!person || t.person_id === person) && hit(`${t.person} ${t.who} ${t.what} ${t.where}`));
  const late = base.filter((t) => t.late).length;
  const shown = base.filter((t) => !show || (show === 'late' ? t.late : t.type === show));
  const count = (x: TaskType) => base.filter((t) => t.type === x).length;
  const missing = people.filter((p) => !person || p.id === person)
    .flatMap((p) => (p.status?.missing ?? []).map((m) => ({ person: p, ...m })))
    .filter((m) => hit(`${m.person.name} ${m.who} ${m.docs.join(' ')}`));
  const openFiles = async (list: File[]) => {
    try {
      if (list.length) setResults(await openStatusFiles(list));
    } catch (err) {
      setResults([{ file: '', ok: false, text: `Can’t open the files: ${err instanceof Error ? err.message : String(err)}` }]);
    }
  };
  const pick = (id: string) => {
    setWho(person === id ? '' : id);
    if (person !== id) work.current?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <section className="today hq" aria-label="My Team">
      <header className="exp-head">
        <h2>My Team</h2>
        <span className="hint">{fmtDate(today)} · from the last file each person sent</span>
        <div className="actions">
          <button type="button" onClick={() => setDialog('new')}>Add Team Member</button>
          <button type="button" className="primary" onClick={() => files.current?.click()}>Open Status Files</button>
          <input ref={files} type="file" multiple hidden accept=".json,application/json" aria-label="Status files"
            onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void openFiles(list); }} />
        </div>
      </header>
      {results.length > 0 && (
        <div className="notice hq-results" role="status">
          <ul>{results.map((r, i) => <li key={i}><span className={`state ${r.ok ? 'ok' : 'bad'}`}>{r.text}</span>{r.file && <span className="sub"> {r.file}</span>}</li>)}</ul>
          <button type="button" onClick={() => setResults([])}>OK</button>
        </div>
      )}
      {mine === 'unreadable' && <p className="warning" role="alert">HQ can’t read your own work right now. Reload this page, and ProviderKeep if it is open.</p>}
      {mine === 'waiting' && <p className="notice" role="status"><span><b>Your own work is not showing here.</b> <a href="../">Open ProviderKeep</a>, unlock it and choose Show in HQ.</span></p>}
      {!people.length ? (
        <EmptyState icon="people" title="No one here yet">Add a team member to get an invite code for them. Your own work shows here once ProviderKeep has providers in this browser and you choose Show in HQ there (also in its Settings).</EmptyState>
      ) : (
        <>
          <section className="card" aria-label="Everyone">
            <h3>Everyone <span className="muted">({people.length})</span></h3>
            <table className="task-table" aria-label="Everyone">
              <thead><tr><th>Name</th><th>Providers</th><th>To do now</th><th>Late</th><th>With payer</th><th>Expiring in 30 days</th><th>Last file</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{people.map((p) => {
                const s = summarize(p, tasks, today), f = lastFile(p, today), m = members.find((x) => x.member_id === p.id);
                const n = (v: number) => (p.status ? v : '');
                return (
                  <tr key={p.id}>
                    <td><b>{p.name}</b></td><td>{n(p.status?.providers ?? 0)}</td><td>{n(s.now)}</td>
                    <td>{s.late ? <span className="state bad">{s.late}</span> : n(0)}</td>
                    <td>{n(p.status?.with_payer ?? 0)}</td><td>{n(s.expiring)}</td>
                    <td><span className={`state ${f.tone}`}>{f.text}</span></td>
                    <td className="cell-end">
                      {m && <button type="button" className="quiet" aria-label={`Edit ${p.name}`} onClick={() => setDialog(m)}>Edit</button>}
                      {p.status && <button type="button" className="quiet" aria-pressed={person === p.id} aria-label={`Show work of ${p.name}`} onClick={() => pick(p.id)}>{person === p.id ? 'Show everyone' : 'Show work'}</button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </section>
          <div className="exp-filters" ref={work}>
            <div className="seg wrap" role="group" aria-label="Type of work">
              <button type="button" aria-pressed={!show} onClick={() => setShow('')}>All ({base.length})</button>
              <button type="button" aria-pressed={show === 'late'} onClick={() => setShow(show === 'late' ? '' : 'late')}>Late ({late})</button>
              {TASK_TYPES.filter((x) => count(x) || show === x).map((x) => <button key={x} type="button" aria-pressed={show === x} onClick={() => setShow(show === x ? '' : x)}>{x} ({count(x)})</button>)}
            </div>
            <label>Name<select value={person} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Search<input type="search" value={q} placeholder="Provider, payer…" onChange={(e) => setQ(e.target.value)} /></label>
          </div>
          <section className="card do-now" aria-label="Needs attention first">
            <h3>Needs attention first</h3>
            {shown.length ? (
              <table className="task-table" aria-label="Needs attention first">
                <thead><tr><th>Name</th><th>To do</th><th>Provider / group</th><th>Payer or credential</th><th>Why</th><th>With payer</th><th>Due</th></tr></thead>
                <tbody>{shown.map((t) => (
                  <tr key={t.key}>
                    <td>{t.person}</td><td><b>{t.type}</b></td><td>{t.who}</td><td>{t.what}{t.where && <span className="sub">{t.where}</span>}</td><td>{t.why}</td>
                    <td>{t.waiting === null ? '' : `${t.waiting} day${t.waiting === 1 ? '' : 's'}`}</td>
                    <td>{t.due ? <span className={t.late ? 'late' : ''}>{fmtDate(t.due)}</span> : 'Now'}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="empty">{tasks.length ? 'Nothing matches these filters.' : 'All caught up. Nothing needs anyone today.'}</p>}
          </section>
          {!show && missing.length > 0 && (
            <section className="card" aria-label="Missing documents">
              <h3>Missing documents <span className="muted">({missing.reduce((n, m) => n + m.docs.length, 0)})</span></h3>
              <table className="task-table" aria-label="Missing documents">
                <thead><tr><th>Name</th><th>Provider / group</th><th>Not on file</th></tr></thead>
                <tbody>{missing.map((m, i) => <tr key={i}><td>{m.person.name}</td><td>{m.who}</td><td>{m.docs.join(', ')}</td></tr>)}</tbody>
              </table>
            </section>
          )}
        </>
      )}
      {dialog && <MemberDialog key={dialog === 'new' ? 'new' : dialog.member_id} member={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}
