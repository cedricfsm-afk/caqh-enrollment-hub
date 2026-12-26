import { loadChecklistEdits } from '../../credentialing/checklists/store';
import { useRemembered } from '../../ui/remember';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../../core/db/db';
import { fmtDate, isoDate, todayIso } from '../../core/model/dates';
import { DateInput } from '../../ui/DateInput';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from '../../ui/icons';
import { loadReadinessIndex } from '../../credentialing/readiness/batch';
import {
  CREDENTIAL_TYPES, MISSING_DOCS, NO_FILTERS, RENEWAL_STATUSES, WINDOWS, applyFilters, collectExpirations, collectMissingDocs, countByWindow,
  icsFileName, renewalCsv, renewalFileName, sortItems, toIcs,
  type CredentialType, type ExpirationItem, type Filters, type QueueGroup, type RenewalStatus, type SortKey,
} from '../../credentialing/expirations/items';
import { loadRenewals, markDocOnFile, setRenewal, updateStoredDate } from '../../credentialing/expirations/store';

const WINDOW_CLASS: Record<QueueGroup, string> = {
  Expired: 'w-expired', '0–30d': 'w-30', '31–60d': 'w-60', '61–90d': 'w-90', '90+d': 'w-later', [MISSING_DOCS]: 'w-docs',
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function download(text: string, type: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ExpirationsDashboard() {
  const today = todayIso();
  const data = useLiveQuery(async () => {
    const [providers, locations, enrollments, payers, renewals, readiness, checklists] = await Promise.all([
      db.providers.toArray(), db.locations.toArray(), db.enrollments.toArray(), db.payers.orderBy('sort_order').toArray(), loadRenewals(), loadReadinessIndex(), loadChecklistEdits(),
    ]);
    return { providers, locations, enrollments, payers, renewals, readiness, checklists };
  }, []);
  const [f, setF] = useRemembered<Filters>('exp.filters', NO_FILTERS);
  const [sort, setSort] = useRemembered<{ key: SortKey; dir: 1 | -1 }>('exp.sort', { key: 'due', dir: 1 });
  const [month, setMonth] = useRemembered('exp.month', () => today.slice(0, 7));
  const [msg, setMsg] = useState('');

  const all = useMemo(() => (data ? [
    ...collectExpirations(data.providers, data.locations, data.enrollments, today, data.payers),
    ...collectMissingDocs(data.providers, data.locations, data.enrollments, data.readiness, data.checklists),
  ] : []), [data, today]);
  // KPIs count everything except the window filter itself, so a tile shows what clicking it will list.
  const base = useMemo(() => applyFilters(all, { ...f, window: null, day: '' }), [all, f]);
  const counts = countByWindow(base);
  const shown = useMemo(
    () => (data ? sortItems(applyFilters(all, f), sort.key, sort.dir, data.renewals) : []),
    [all, f, data, sort],
  );
  if (!data) return null;
  const { renewals } = data;
  const dated = shown.filter((i) => i.due);
  const payerNames = new Map(data.payers.map((p) => [p.payer_id, p.name]));
  const payerName = (id: string) => payerNames.get(id) ?? id;

  const toggleType = (t: CredentialType) =>
    setF((c) => ({ ...c, types: c.types.includes(t) ? c.types.filter((x) => x !== t) : [...c.types, t] }));
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }));
  const ariaSort = (key: SortKey) => (sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none');
  const Th = ({ k, children }: { k: SortKey; children: string }) => (
    <th aria-sort={ariaSort(k)}><button type="button" className="sort" onClick={() => sortBy(k)}>{children}{sort.key === k && (sort.dir === 1 ? <ChevronUp /> : <ChevronDown />)}</button></th>
  );

  // Calendar grid: calendar days, local time, weeks start Sunday.
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => isoDate(new Date(y, m - 1, i + 1)))];
  while (cells.length % 7) cells.push(null);
  const byDay = new Map<string, ExpirationItem[]>();
  for (const i of base) if (i.due.startsWith(month)) byDay.set(i.due, [...(byDay.get(i.due) ?? []), i]);
  const shiftMonth = (n: number) => setMonth(isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7));
  const monthLabel = first.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  return (
    <section className="expirations" aria-label="Expirations dashboard">
      <header className="exp-head">
        <h2>Expirations</h2>
        <div className="actions">
          <button type="button" disabled={!shown.length}
            onClick={() => { download(renewalCsv(shown, renewals, payerName), 'text/csv;charset=utf-8', renewalFileName(today)); setMsg(`Exported ${shown.length} rows.`); }}>
            Export Renewal CSV
          </button>
          <button type="button" disabled={!dated.length} title="Holds only credential type, initials and date"
            onClick={() => { download(toIcs(dated), 'text/calendar;charset=utf-8', icsFileName(today)); setMsg(`Exported ${dated.length} calendar events (no PHI).`); }}>
            Export .ics (no PHI)
          </button>
        </div>
      </header>
      {msg && <p role="status" className="exp-msg">{msg}</p>}

      <div className="exp-filters">
      <div className="kpis" role="group" aria-label="Expiration windows">
        {([...WINDOWS, MISSING_DOCS] as const).map((w) => (
          <button key={w} type="button" className={`kpi ${WINDOW_CLASS[w]}`} aria-pressed={f.window === w}
            onClick={() => setF((c) => ({ ...c, window: c.window === w ? null : w, day: '' }))}>
            <span className="n">{counts[w]}</span><span className="l">{w}</span>
          </button>
        ))}
      </div>
        {f.day && <button type="button" onClick={() => setF((c) => ({ ...c, day: '' }))}>Clear day {fmtDate(f.day)}</button>}
        {JSON.stringify(f) !== JSON.stringify(NO_FILTERS) && <button type="button" onClick={() => setF(NO_FILTERS)}>Reset filters</button>}
      </div>

      <div className="exp-filters">
        <fieldset className="status-filter"><legend>Credential type</legend>
          {CREDENTIAL_TYPES.map((t) => (
            <label key={t} className="inline"><input type="checkbox" checked={f.types.includes(t)} onChange={() => toggleType(t)} />{t}</label>
          ))}
        </fieldset>
        <label>Window
          <select value={f.window ?? ''} onChange={(e) => setF((c) => ({ ...c, window: (e.target.value || null) as QueueGroup | null }))}>
            <option value="">All windows</option>
            {[...WINDOWS, MISSING_DOCS].map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
        <label>Payer
          <select value={f.payer_id} onChange={(e) => setF((c) => ({ ...c, payer_id: e.target.value }))}>
            <option value="">All payers</option>
            {data.payers.map((p) => <option key={p.payer_id} value={p.payer_id}>{p.name}</option>)}
          </select>
        </label>
        <label>Search
          <input type="search" value={f.search} placeholder="Name, NPI…" onChange={(e) => setF((c) => ({ ...c, search: e.target.value }))} />
        </label>
      </div>

      <div className="exp-body">
        <section className="calendar" aria-label="Monthly calendar">
          <div className="cal-head">
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft /></button>
            <h3>{monthLabel}</h3>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight /></button>
            <button type="button" onClick={() => setMonth(today.slice(0, 7))}>Today</button>
          </div>
          <div className="cal-grid" role="group" aria-label={monthLabel}>
            {WEEKDAYS.map((d) => <div key={d} className="cal-dow" aria-hidden="true">{d}</div>)}
            {cells.map((iso, n) => {
              if (!iso) return <div key={`x${n}`} className="cal-cell empty" />;
              const list = byDay.get(iso) ?? [];
              const cls = ['cal-cell', iso === today ? 'today' : '', f.day === iso ? 'selected' : ''].filter(Boolean).join(' ');
              return (
                <button key={iso} type="button" className={cls} disabled={!list.length}
                  aria-label={`${fmtDate(iso)}: ${list.length} due`} title={list.map((i) => `${i.type}, ${i.owner}`).join('\n') || undefined} aria-pressed={f.day === iso}
                  onClick={() => setF((c) => ({ ...c, day: c.day === iso ? '' : iso, window: null }))}>
                  <span className="d">{Number(iso.slice(8))}</span>
                  {list.slice(0, 3).map((i) => <span key={i.id} className={`chip ${WINDOW_CLASS[i.window]}`}>{i.type} · {i.initials}</span>)}
                  {list.length > 3 && <span className="chip more">+{list.length - 3}</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="queue" aria-label="Action queue">
          <h3>Action queue <span className="muted">({shown.length})</span></h3>
          {!shown.length ? <p className="empty">{all.length ? 'Nothing matches these filters.' : 'No dates to watch yet. License, DEA, malpractice and CAQH dates show here once a provider has them.'}</p> : (
            <table aria-label="Action queue">
              <thead>
                <tr>
                  <Th k="owner">Provider / group</Th><Th k="type">Credential</Th><th>Detail</th>
                  <Th k="due">Due</Th><th>Days</th><th>Date on file</th><Th k="renewal">Renewal status</Th><th>Affected payers</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => {
                  const label = `${i.owner} ${i.type}${i.type === 'Document' ? ` ${i.detail}` : ''}`;
                  return (
                    <tr key={`${i.window}|${i.id}`} className={WINDOW_CLASS[i.window]}>
                      <td>{i.owner}</td>
                      <td>{i.type}</td>
                      <td>{i.detail}</td>
                      <td><span className={`win ${WINDOW_CLASS[i.window]}`}>{i.due ? fmtDate(i.due) : 'Not on file'}</span></td>
                      <td>{i.days === null ? '' : i.days < 0 ? `${-i.days} ago` : i.days}</td>
                      <td>
                        {i.window === MISSING_DOCS ? (
                          <button type="button" aria-label={`Mark ${i.detail} on file for ${i.owner}`}
                            onClick={() => void markDocOnFile(i).then(() => setMsg(`Marked ${i.detail} on file for ${i.owner}.`))}>Mark on file</button>
                        ) : (
                          <DateInput value={i.stored_date}
                            aria-label={`${label} ${i.type === 'CAQH Attestation' ? 'last attested' : i.type === 'Payer Renewal' || i.type === 'Payer Contract' ? 'due' : 'expires'}`}
                            onChange={(v) => { if (v) void updateStoredDate(i, v); }} />
                        )}
                      </td>
                      <td>
                        <select aria-label={`${label} renewal status`} value={renewals[i.id] ?? 'Not Started'}
                          onChange={(e) => void setRenewal(i.id, e.target.value as RenewalStatus)}>
                          {RENEWAL_STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td>{i.payer_ids.length ? i.payer_ids.map(payerName).sort().join(', ') : <span className="muted">None</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </section>
  );
}
