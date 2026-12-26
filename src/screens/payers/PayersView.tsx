import { type Snapshot, loadSnapshot } from '../../core/db/snapshot';
import { locationName, providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { fmtDate, todayIso } from '../../core/model/dates';
import { isTerminated, type Enrollment } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';
import { downloadBytes } from '../../ui/download';
import { ExternalIcon } from '../../ui/icons';
import { PickMenu, pickSummary } from '../../ui/PickMenu';
import { useRemembered } from '../../ui/remember';
import { EmptyState } from '../../ui/topics';
import type { OpenTarget } from '../today/TodayView';
import { BILL_LABELS, billCell, showsPlans, type BillState } from './billing';
import { directoryRows, markChecked, type DirectoryRow } from './directory';
import { payerSpeed } from './speed';
import { Changes } from './Changes';
import { Contracts } from './Contracts';

export type PayersTab = 'bill' | 'contracts' | 'changes' | 'speed' | 'directory';
export const PAYERS_TAB = 'payers.tab';
const TABS: { id: PayersTab; label: string; hint: string }[] = [
  { id: 'bill', label: 'Who Can Bill', hint: 'Which providers can bill each payer, on the day you pick.' },
  { id: 'contracts', label: 'Contracts & Payments', hint: 'What each group has signed and set up with each payer.' },
  { id: 'changes', label: 'Report Changes', hint: 'Who must hear about a new address, owner or name, and by when.' },
  { id: 'speed', label: 'Payer Speed', hint: 'How long each payer takes, from your own dates.' },
  { id: 'directory', label: 'Directory Checks', hint: 'Look yourself up in each payer’s directory and fix what is wrong.' },
];
const DOT: Record<BillState, string> = { yes: 'badge ok', check: 'badge warn', later: 'badge info', pending: 'badge info', draft: 'badge', no: 'badge bad', none: '' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

function WhoCanBill({ data, today, onOpen }: { data: Snapshot; today: string; onOpen: (t: OpenTarget) => void }) {
  const [day, setDay] = useState(today);
  const [loc, setLoc] = useRemembered('bill.location', '');
  const [q, setQ] = useRemembered('bill.q', '');
  const [picked, setPicked] = useRemembered<string[]>('bill.payers', []);
  const [show, setShow] = useRemembered<BillState | ''>('bill.show', '');
  const [msg, setMsg] = useState('');
  const locations = data.locations.filter((l) => !isTerminated(l)).map((l) => ({ id: l.location_id, name: locationName(l) })).sort(byName);
  const location = locations.some((l) => l.id === loc) ? loc : '';
  const on = day || today;
  const table = useMemo(() => {
    const at = new Map(locations.map((l) => [l.id, l.name]));
    const found = new Map(data.enrollments.map((e): [string, Enrollment] => [`${e.provider_id}|${e.location_id}|${e.payer_id}`, e]));
    const pairs = new Set([...data.assignments, ...data.enrollments].map((x) => `${x.provider_id}|${x.location_id}`));
    // Only payers someone has dealt with: a column of blanks says nothing.
    const used = new Set(data.enrollments.filter((e) => at.has(e.location_id)).map((e) => e.payer_id));
    const payers = data.payers.filter((p) => used.has(p.payer_id)).sort((a, b) => a.sort_order - b.sort_order);
    const rows = data.providers.filter((p) => !isTerminated(p)).flatMap((p) => locations.filter((l) => pairs.has(`${p.provider_id}|${l.id}`)).map((l) => ({
      key: `${p.provider_id}|${l.id}`, provider: p, name: providerName(p), where: l, cells: new Map(payers.map((y) => {
        const e = found.get(`${p.provider_id}|${l.id}|${y.payer_id}`);
        const cell = billCell(e, on);
        return [y.payer_id, { ...cell, plans: showsPlans(cell.state) ? (e?.plans ?? []).join(', ') : '' }];
      })),
    }))).sort((a, b) => byName(a, b) || byName(a.where, b.where));
    return { payers, rows };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, on]);
  const needle = q.trim().toLowerCase();
  const payers = table.payers.filter((p) => !picked.length || picked.includes(p.payer_id));
  const inScope = table.rows.filter((r) => (!location || r.where.id === location) && (!needle || `${r.name} ${r.provider.individual_npi}`.toLowerCase().includes(needle)));
  const rows = inScope.filter((r) => !show || payers.some((p) => r.cells.get(p.payer_id)!.state === show));
  const count = (s: BillState) => inScope.reduce((n, r) => n + payers.filter((p) => r.cells.get(p.payer_id)!.state === s).length, 0);
  if (!table.rows.length || !table.payers.length) return <EmptyState icon="card" title="See who can bill which payer">Add providers, assign them to a facility and tick their payers in Provider Info. This grid then shows who can see whose patients.</EmptyState>;
  const save = async () => {
    const { writeXlsx } = await import('../../forms/report/xlsx');
    const words = (c: { state: BillState; text: string; plans: string }) => (c.state === 'none' ? BILL_LABELS.none : `${BILL_LABELS[c.state]}: ${c.text}${c.plans ? `. Plans: ${c.plans}` : ''}`);
    const name = `who-can-bill-${on}.xlsx`;
    downloadBytes(await writeXlsx([{ name: 'Who can bill', widths: [28, 13, 32, ...payers.map(() => 26)], rows: [['Provider', 'NPI', 'Location', ...payers.map((p) => p.name)], ...rows.map((r) => [r.name, r.provider.individual_npi, r.where.name, ...payers.map((p) => words(r.cells.get(p.payer_id)!))])] }]), name, XLSX);
    setMsg(`Saved ${name}.`);
  };
  return (
    <>
      <div className="exp-filters">
        <label>Visit on<DateInput value={day} onChange={setDay} /></label>
        <label>Facility<select value={location} onChange={(e) => setLoc(e.target.value)}><option value="">All</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <PickMenu label="Payers" search="Find a payer" summary={pickSummary(table.payers.filter((p) => picked.includes(p.payer_id)).map((p) => p.name), -1, { all: 'All', none: 'All' })}
          tools={picked.length > 0 && <button type="button" className="link" onClick={() => setPicked([])}>Show all payers</button>}>
          {(n) => table.payers.filter((p) => p.name.toLowerCase().includes(n)).map((p) => (
            <label key={p.payer_id} className="inline"><input type="checkbox" checked={picked.includes(p.payer_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.payer_id] : picked.filter((x) => x !== p.payer_id))} />{p.name}</label>
          ))}
        </PickMenu>
        <label>Show<select value={show} onChange={(e) => setShow(e.target.value as BillState | '')}><option value="">Everyone</option>
          {(Object.keys(BILL_LABELS) as BillState[]).map((s) => <option key={s} value={s}>{BILL_LABELS[s]} ({count(s)})</option>)}</select></label>
        <label>Search<input type="search" value={q} placeholder="Provider or NPI" onChange={(e) => setQ(e.target.value)} /></label>
        <button type="button" onClick={() => void save()}>Download Excel</button>
        <span className="hint" role="status">{msg}</span>
      </div>
      {rows.length ? (
        <div className="bill-grid" tabIndex={0} role="group" aria-label="Who can bill (scroll)">
          <table aria-label="Who can bill">
            <thead><tr><th scope="col">Provider</th>{payers.map((p) => <th key={p.payer_id} scope="col">{p.name}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.name}<span className="sub">{r.where.name}</span></th>
                {payers.map((p) => {
                  const c = r.cells.get(p.payer_id)!;
                  return <td key={p.payer_id} className={show && c.state !== show ? 'dim' : undefined}>{c.state === 'none' ? <span className="muted" title="Not enrolled">–<span className="sr-only">Not enrolled</span></span> : (
                    <button type="button" className="cell" aria-label={`${r.name}, ${p.name}: ${BILL_LABELS[c.state]}, ${c.text}${c.plans ? `. Plans: ${c.plans}` : ''}`} onClick={() => onOpen({ providerId: r.provider.provider_id, locationId: r.where.id, payerId: p.payer_id })}>
                      <span className={DOT[c.state]}>{BILL_LABELS[c.state]}</span><span className="sub">{c.text}</span>{c.plans && <span className="sub plan-list" title={c.plans}>{c.plans}</span>}</button>
                  )}</td>;
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="empty">Nobody matches these filters.</p>}
      <p className="hint">“Can bill” means approved and past the effective date you entered. It is your record, not an answer from the payer.</p>
    </>
  );
}

const days = (n: number | null) => (n === null ? '' : `${n} day${n === 1 ? '' : 's'}`);

function Speed({ data, today }: { data: Snapshot; today: string }) {
  const rows = useMemo(() => payerSpeed(data.enrollments, data.payers, today), [data, today]);
  if (!rows.length) return <EmptyState icon="clock" title="No dates to measure yet">Enter the date submitted on each enrollment. When you set it to Approved, the app notes the day and shows here how long each payer takes.</EmptyState>;
  const guessed = rows.reduce((n, r) => n + r.guessed, 0);
  return (
    <>
      <table className="speed-table" aria-label="Payer speed">
        <thead><tr><th>Payer</th><th>Usually takes</th><th>Range</th><th>Measured on</th><th>Waiting now</th><th>Longest wait</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.payer.payer_id}>
            <th scope="row">{r.payer.name}</th>
            <td>{r.typical === null ? <span className="muted">No approvals yet</span> : <b>{r.guessed === r.finished ? 'About ' : ''}{days(r.typical)}</b>}</td>
            <td>{r.finished > 1 ? `${r.fastest} to ${r.slowest} days` : ''}</td>
            <td>{r.finished ? `${r.finished} request${r.finished === 1 ? '' : 's'}` : ''}</td>
            <td>{r.waiting || ''}</td>
            <td>{r.longest !== null && (r.typical !== null && r.longest > r.typical ? <span className="badge warn">{days(r.longest)}, longer than usual</span> : days(r.longest))}</td>
          </tr>
        ))}</tbody>
      </table>
      <p className="hint">From the date submitted to the date approved.{guessed > 0 && ` ${guessed} older request${guessed === 1 ? ' has' : 's have'} no approval date, so ${guessed === 1 ? 'its' : 'their'} effective date is used and the days are a guess.`}</p>
    </>
  );
}

function Directory({ data, today }: { data: Snapshot; today: string }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [dueOnly, setDueOnly] = useRemembered('directory.due', false);
  const [msg, setMsg] = useState('');
  const all = useMemo(() => directoryRows(data, today), [data, today]);
  if (!all.length) return <EmptyState icon="book" title="Nothing to check yet">Once a provider is approved with a payer, the payer’s directory shows up here every 90 days. Set another number of days in Payer settings.</EmptyState>;
  const rows = all.filter((r) => !dueOnly || r.isDue);
  const chosen = rows.filter((r) => ticked.includes(r.key));
  const mark = async (list: DirectoryRow[]) => {
    await markChecked(list, today);
    setTicked([]);
    setMsg(list.length === 1 ? `${list[0].payer.name} at ${locationName(list[0].location)} marked checked today.` : `${list.length} directories marked checked today.`);
  };
  return (
    <>
      <div className="exp-filters">
        <label className="inline"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> Only what is due ({all.filter((r) => r.isDue).length})</label>
        <button type="button" disabled={!chosen.length} onClick={() => void mark(chosen)}>Mark {chosen.length || ''} checked today</button>
        <span className="hint" role="status">{msg}</span>
      </div>
      {rows.length ? (
        <table className="directory-table" aria-label="Directory checks">
          <thead><tr>
            <th><input type="checkbox" aria-label="Tick all" checked={rows.every((r) => ticked.includes(r.key))} onChange={(e) => setTicked(e.target.checked ? rows.map((r) => r.key) : [])} /></th>
            <th>Payer</th><th>Facility</th><th>Should list</th><th>Last checked</th><th>Next check</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td><input type="checkbox" aria-label={`Tick ${r.payer.name}, ${locationName(r.location)}`} checked={ticked.includes(r.key)} onChange={(e) => setTicked(e.target.checked ? [...ticked, r.key] : ticked.filter((k) => k !== r.key))} /></td>
              <th scope="row">{r.payer.portal_url && /^https?:/i.test(r.payer.portal_url) ? <a href={r.payer.portal_url} target="_blank" rel="noopener noreferrer" title="Opens the payer portal in a new tab">{r.payer.name} <ExternalIcon /></a> : r.payer.name}</th>
              <td>{locationName(r.location)}<span className="sub">{[r.location.service_address_1, r.location.service_city, r.location.service_phone].filter(Boolean).join(', ')}</span></td>
              <td>{r.providers.map(providerName).join('; ')}</td>
              <td>{r.last ? fmtDate(r.last) : 'Never'}</td>
              <td>{r.isDue ? <span className="badge warn">Due{r.due ? ` ${fmtDate(r.due)}` : ''}</span> : <span className="badge ok">{fmtDate(r.due)}</span>}</td>
              <td className="cell-end"><button type="button" aria-label={`Mark ${r.payer.name}, ${locationName(r.location)} checked`} onClick={() => void mark([r])}>Mark checked</button></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="empty">Nothing is due.</p>}
      <p className="hint">Check the name, address, phone, specialty and whether new patients are accepted. Health plans may take unchecked providers out of their directories.</p>
    </>
  );
}

/** Everything seen from the payer's side: who can bill, how long it takes, and what their directory says. */
export function PayersView({ onOpen }: { onOpen: (t: OpenTarget) => void }) {
  const today = todayIso();
  const data = useLiveQuery(loadSnapshot, []);
  const [tab, setTab] = useRemembered<PayersTab>(PAYERS_TAB, 'bill');
  if (!data) return null;
  return (
    <section className="payers-view" aria-label="Payers">
      <header className="hub-head">
        <h2>Payers</h2>
        <div className="seg" role="group" aria-label="What to see">{TABS.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}</div>
        <span className="hint">{TABS.find((t) => t.id === tab)!.hint}</span>
      </header>
      <div className="payers-body">
        {tab === 'bill' ? <WhoCanBill data={data} today={today} onOpen={onOpen} /> : tab === 'contracts' ? <Contracts data={data} /> : tab === 'changes' ? <Changes data={data} today={today} /> : tab === 'speed' ? <Speed data={data} today={today} /> : <Directory data={data} today={today} />}
      </div>
    </section>
  );
}
