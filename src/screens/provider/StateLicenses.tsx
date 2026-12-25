import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { CDS_STATES, cdsList, cleanState, licensesOf } from '../../core/model/credentials';
import { newId } from '../../core/model/id';
import type { Provider, ProviderLicense, StateRegistration } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';
import { CardTitle } from '../../ui/topics';
import { PlusIcon } from '../../ui/icons';

const state2 = (v: string) => cleanState(v).replace(/[^A-Z]/g, '').slice(0, 2);

/** Read-modify-write against the saved row, so two quick edits never undo each other. */
async function patch(id: string, fn: (p: Provider) => Partial<Provider>) {
  const p = await db.providers.get(id);
  if (p) await upsert('providers', { ...p, ...fn(p) }, 'ui');
}

function Cell({ label, value, onSave, clean, short }: { label: string; value: string; onSave: (v: string) => void; clean?: (v: string) => string; short?: boolean }) {
  return (
    <input aria-label={label} className={short ? 'short' : undefined} defaultValue={value} key={value} onBlur={(e) => {
      const v = clean ? clean(e.target.value) : e.target.value.trim();
      if (v !== value) onSave(v); else e.target.value = v;
    }} />
  );
}

function Registrations({ title, hint, what, list, onEdit }: {
  title: string; hint: string; what: string; list: StateRegistration[]; onEdit: (fn: (l: StateRegistration[]) => StateRegistration[]) => void;
}) {
  const set = (id: string, p: Partial<StateRegistration>) => onEdit((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return (
    <div className="state-list">
      <h4>{title}</h4>
      <p className="hint">{hint}</p>
      {list.length > 0 && (
        <table aria-label={title}>
          <thead><tr><th>State</th><th>Number</th><th>Expires</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{list.map((r, i) => (
            <tr key={r.id}>
              <td><Cell short label={`${what} state ${i + 1}`} value={r.state} clean={state2} onSave={(v) => set(r.id, { state: v })} /></td>
              <td><Cell label={`${what} number ${i + 1}`} value={r.number} onSave={(v) => set(r.id, { number: v })} /></td>
              <td><DateInput aria-label={`${what} expires ${i + 1}`} value={r.exp_date} onChange={(v) => set(r.id, { exp_date: v })} /></td>
              <td className="cell-end"><button type="button" className="quiet" aria-label={`Remove ${what} ${i + 1}`} onClick={() => onEdit((l) => l.filter((x) => x.id !== r.id))}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <button type="button" onClick={() => onEdit((l) => [...l, { id: newId(), state: '', number: '', exp_date: '' }])}><PlusIcon />Add {what}</button>
    </div>
  );
}

/** Licenses, DEA registrations and state drug permits in every state. The main license and DEA stay in their own card. */
export function StateLicenses({ provider: p }: { provider: Provider }) {
  const rows = p.licenses ?? [];
  const main = licensesOf(p).find((l) => l.main);
  const same = (l: ProviderLicense) => !!main && l.number.trim().toUpperCase() === main.number.toUpperCase() && (!cleanState(l.state) || !main.state || cleanState(l.state) === main.state);
  const mainAt = rows.findIndex(same);
  const edit = (fn: (l: ProviderLicense[]) => ProviderLicense[]) => void patch(p.provider_id, (cur) => ({ licenses: fn(cur.licenses ?? []) }));
  const set = (i: number, v: Partial<ProviderLicense>) => edit((l) => l.map((x, n) => (n === i ? { ...x, ...v } : x)));
  const others = rows.map((l, i) => ({ l, i })).filter((x) => x.i !== mainAt);
  const setMainCompact = (on: boolean) => {
    const compact = on ? 'Yes' as const : 'No' as const;
    if (mainAt >= 0) set(mainAt, { compact });
    else if (main) edit((l) => [{ state: main.state, number: main.number, type: p.degree, status: 'Active', issue_date: main.issue_date, exp_date: main.exp_date, compact, manual: true }, ...l]);
  };
  return (
    <section className="card" aria-label="Licenses by state">
      <CardTitle title="Licenses by state" />
      <div className="state-list">
        <h4>State licenses</h4>
        <p className="hint">The app uses the license that matches each location&rsquo;s state. Tick Compact for a multistate license.</p>
        {(main || others.length > 0) && (
          <table aria-label="State licenses">
            <thead><tr><th>State</th><th>Type</th><th>Number</th><th>Expires</th><th>Compact</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {main && (
                <tr>
                  <td>{main.state || '?'}</td><td>{main.type || p.degree} <span className="badge">Main</span></td><td>{main.number}</td>
                  <td><DateInput aria-label="Main license expires" value={main.exp_date} onChange={(v) => void patch(p.provider_id, () => ({ primary_license_exp: v }))} /></td>
                  <td><input type="checkbox" aria-label="Main license is compact" checked={main.compact} onChange={(e) => setMainCompact(e.target.checked)} /></td><td />
                </tr>
              )}
              {others.map(({ l, i }, n) => (
                <tr key={i}>
                  <td><Cell short label={`License state ${n + 1}`} value={l.state} clean={state2} onSave={(v) => set(i, { state: v })} /></td>
                  <td><Cell short label={`License type ${n + 1}`} value={l.type} onSave={(v) => set(i, { type: v })} /></td>
                  <td><Cell label={`License number ${n + 1}`} value={l.number} onSave={(v) => set(i, { number: v })} /></td>
                  <td><DateInput aria-label={`License expires ${n + 1}`} value={l.exp_date} onChange={(v) => set(i, { exp_date: v })} /></td>
                  <td><input type="checkbox" aria-label={`License ${n + 1} is compact`} checked={l.compact === 'Yes'} onChange={(e) => set(i, { compact: e.target.checked ? 'Yes' : 'No' })} /></td>
                  <td className="cell-end"><button type="button" className="quiet" aria-label={`Remove license ${n + 1}`} onClick={() => edit((x) => x.filter((_, k) => k !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <button type="button" onClick={() => edit((l) => [...l, { state: '', number: '', type: p.degree, status: 'Active', issue_date: '', exp_date: '', compact: 'No', manual: true }])}><PlusIcon />Add license</button>
      </div>
      <Registrations title="Other DEA registrations" what="DEA registration" hint="DEA wants a separate registration in each state where the provider prescribes or stores controlled drugs."
        list={p.dea_registrations ?? []} onEdit={(fn) => void patch(p.provider_id, (cur) => ({ dea_registrations: fn(cur.dea_registrations ?? []) }))} />
      <Registrations title="State drug permits (CDS / CSR)" what="drug permit" hint={`Only for providers who prescribe controlled drugs, in these states: ${[...CDS_STATES].join(', ')}.`}
        list={cdsList(p)} onEdit={(fn) => void patch(p.provider_id, (cur) => ({ cds_registrations: fn(cdsList(cur)) }))} />
    </section>
  );
}
