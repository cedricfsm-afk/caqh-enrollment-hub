import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { fmtDate, todayIso } from '../model/dates';
import { DateInput } from '../ui/DateInput';
import { Modal } from '../ui/Modal';
import { useRemembered } from '../ui/remember';
import { EmptyState } from '../ui/topics';
import { confirmDiscard, useUnsaved } from '../ui/unsaved';
import { CUSTOMER_STATUSES, blankCustomer, customerState, type Customer } from './customers';
import { loadCustomers, removeCustomer, saveCustomer } from './store';

type Show = '' | 'due' | Customer['status'];
const FILTERS: { id: Show; label: string }[] = [
  { id: '', label: 'All' }, { id: 'due', label: 'Renewal in 30 days' }, { id: 'Active', label: 'Active' }, { id: 'Trying it', label: 'Trying it' }, { id: 'Ended', label: 'Ended' },
];

export function CustomersView() {
  const today = todayIso();
  const all = useLiveQuery(loadCustomers, []);
  const [show, setShow] = useRemembered<Show>('hq.customers.show', '');
  const [q, setQ] = useRemembered('hq.customers.q', '');
  const [open, setOpen] = useState<{ start: Customer; isNew: boolean } | null>(null);
  if (!all) return null;
  const needle = q.trim().toLowerCase();
  const base = all.map((c) => ({ c, state: customerState(c, today) }))
    .filter(({ c }) => !needle || [c.name, c.email, c.country, c.plan, c.notes].join(' ').toLowerCase().includes(needle));
  const match = (f: Show) => base.filter(({ c, state }) => !f || (f === 'due' ? state.due : c.status === f));
  // Renewals that need a word come first, then by name.
  const rows = match(show).sort((a, b) => Number(b.state.due) - Number(a.state.due) || (a.state.due ? a.c.renews_on.localeCompare(b.c.renews_on) : 0) || a.c.name.localeCompare(b.c.name));
  return (
    <section className="today hq customers" aria-label="Customers">
      <header className="exp-head">
        <h2>Customers</h2>
        <span className="hint">You type these in. Nothing is sent anywhere</span>
        <div className="actions"><button type="button" className="primary" onClick={() => setOpen({ start: blankCustomer(), isNew: true })}>Add Customer</button></div>
      </header>
      {!all.length ? <EmptyState icon="people" title="No customers yet">Add the first person who tries ProviderKeep. HQ then reminds you when a renewal is near.</EmptyState> : (
        <>
          <div className="exp-filters">
            <div className="seg wrap" role="group" aria-label="Status">
              {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={show === f.id} onClick={() => setShow(f.id)}>{f.label} ({match(f.id).length})</button>)}
            </div>
            <label>Search<input type="search" value={q} placeholder="Name, email…" onChange={(e) => setQ(e.target.value)} /></label>
          </div>
          <section className="card">
            {rows.length ? (
              <table className="task-table" aria-label="Customers">
                <thead><tr><th>Customer</th><th>Country</th><th>Plan</th><th>Status</th><th>Paid</th><th>Renews</th><th>Notes</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{rows.map(({ c, state }) => (
                  <tr key={c.id}>
                    <td><b>{c.name}</b><span className="sub">{c.email}</span></td><td>{c.country}</td><td>{c.plan}</td>
                    <td><span className={`state ${state.tone}`}>{state.text}</span></td>
                    <td>{[c.paid, c.paid_on && `on ${fmtDate(c.paid_on)}`].filter(Boolean).join(' ')}</td><td>{fmtDate(c.renews_on)}</td>
                    <td className="note-cell">{c.notes}</td>
                    <td className="cell-end"><button type="button" className="quiet" aria-label={`Open ${c.name}`} onClick={() => setOpen({ start: c, isNew: false })}>Open</button></td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="empty">Nothing matches these filters.</p>}
          </section>
        </>
      )}
      {open && <CustomerDialog key={open.start.id} {...open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function CustomerDialog({ start, isNew, onClose }: { start: Customer; isNew: boolean; onClose: () => void }) {
  const [c, setC] = useState(start);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  useUnsaved(JSON.stringify(c) !== JSON.stringify(start));
  const set = (patch: Partial<Customer>) => { setC((x) => ({ ...x, ...patch })); setError(''); };
  const close = () => { if (confirmDiscard()) onClose(); };
  const run = async (job: () => Promise<void>) => {
    try { await job(); onClose(); } catch (err) { setError(`Could not save: ${err instanceof Error ? err.message : String(err)}`); }
  };
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!c.name.trim()) return setError('Enter a name.');
    if (e.currentTarget.querySelector('[aria-invalid=true]')) return setError('Check the date. Use MM-DD-YYYY.');
    void run(() => saveCustomer({ ...c, name: c.name.trim(), email: c.email.trim() }));
  };
  const text = (label: string, key: 'name' | 'email' | 'country' | 'plan' | 'paid', placeholder = '', list?: string) => (
    <label>{label}<input autoComplete="off" list={list} placeholder={placeholder} value={c[key]} onChange={(e) => set({ [key]: e.target.value })} /></label>
  );
  const title = isNew ? 'Add Customer' : 'Edit Customer';
  return (
    <Modal label={title} onClose={close} onSubmit={save} className="login-dialog">
      <h2>{title}</h2>
      <div className="form-section">
        {text('Name', 'name')}{text('Email', 'email')}
        {text('Country', 'country', '', 'hq-countries')}<datalist id="hq-countries"><option value="US" /><option value="Philippines" /></datalist>
        {text('Plan', 'plan', 'Solo, or Team and how many')}
        <label>Status<select value={c.status} onChange={(e) => set({ status: e.target.value as Customer['status'] })}>{CUSTOMER_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        {text('Paid', 'paid', 'Amount with currency')}
        <label>Paid on<DateInput value={c.paid_on} onChange={(paid_on) => set({ paid_on })} /></label>
        <label>Renews on<DateInput value={c.renews_on} onChange={(renews_on) => set({ renews_on })} /></label>
        <label className="tall">Notes<textarea className="follow-note" rows={3} value={c.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {asking ? (
        <div className="row-actions" role="alertdialog" aria-label="Confirm delete">
          <p>Delete {start.name}? This can’t be undone.</p>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Keep</button>
          <button type="button" className="danger" onClick={() => void run(() => removeCustomer(start.id))}>Delete</button>
        </div>
      ) : (
        <div className="row-actions">
          {!isNew && <button type="button" className="danger-quiet" onClick={() => setAsking(true)}>Delete customer</button>}
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="primary">Save customer</button>
        </div>
      )}
    </Modal>
  );
}
