import { useState } from 'react';
import { CATALOG_CHECKED, FORM_CATALOG } from './catalog';
import { searchForms, type FormQuery } from './search';
import { US_STATES } from '../../core/model/states';
import { SPECIALTIES, type PayerForm, type Specialty } from './types';

const WHO: Record<PayerForm['who'][number], string> = { individual: 'Individual / Provider', group: 'Group', facility: 'Facility' };
const FILE: Record<PayerForm['file'], string> = { pdf: 'Fillable PDF', xlsx: 'Excel', print: 'Print only', online: 'Online only' };
/** Long lists (a whole TRICARE region) are cut short; the full list is in the tooltip. */
const statesText = (s: string[]) => (s.length > 6
  ? <span title={s.join(', ')}>{s.slice(0, 4).join(', ')} +{s.length - 4} more</span>
  : s.join(', ') || 'All');
const EMPTY: FormQuery = { text: '', state: '', who: '', specialty: '', file: '' };

/** Searchable list of payers' own enrollment forms. Links open the payer's site in a new tab; no data is sent. */
export function FormFinder({ onFill }: { onFill: (kind: 'pdf' | 'sheet') => void }) {
  const [q, setQ] = useState<FormQuery>(EMPTY);
  const set = (patch: Partial<FormQuery>) => setQ((cur) => ({ ...cur, ...patch }));
  const found = searchForms(FORM_CATALOG, q);
  const filtered = Object.values(q).some(Boolean);
  return (
    <section className="expirations form-finder" aria-label="Find a form">
      <div className="exp-filters">
        <label>Payer or form name
          <input type="search" value={q.text} placeholder="e.g. Superior, BCBSTX, 855I" onChange={(e) => set({ text: e.target.value })} />
        </label>
        <label>State
          <select value={q.state} onChange={(e) => set({ state: e.target.value })}>
            <option value="">Any state</option>
            {US_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        <label>Form is for
          <select value={q.who} onChange={(e) => set({ who: e.target.value as FormQuery['who'] })}>
            <option value="">Anyone</option>
            <option value="individual">Individual / Provider</option>
            <option value="group">Group / Facility</option>
          </select>
        </label>
        <label>Specialty
          <select value={q.specialty} onChange={(e) => set({ specialty: e.target.value as FormQuery['specialty'] })}>
            <option value="">Any specialty</option>
            {(Object.entries(SPECIALTIES) as [Specialty, string][]).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
          </select>
        </label>
        <label>File type
          <select value={q.file} onChange={(e) => set({ file: e.target.value as FormQuery['file'] })}>
            <option value="">Any type</option>
            <option value="pdf">Fillable PDF</option>
            <option value="xlsx">Excel</option>
            <option value="print">Print only</option>
            <option value="online">Online only</option>
          </select>
        </label>
        {filtered && <button type="button" onClick={() => setQ(EMPTY)}>Clear</button>}
      </div>
      <p className="muted" role="status">{found.length} result{found.length === 1 ? '' : 's'}. Links open the payer's site and send no data. Links last checked {CATALOG_CHECKED}.</p>
      {found.length ? (
        <table aria-label="Payer forms">
          <thead><tr><th>Payer</th><th>State</th><th>Form</th><th>For</th><th>Specialty</th><th>Type</th><th>Actions</th></tr></thead>
          <tbody>
            {found.map((f) => (
              <tr key={f.url + f.title}>
                <td><b>{f.payer}</b></td>
                <td>{statesText(f.states)}</td>
                <td>{f.title}{f.note && <div className="muted">{f.note}</div>}
                  {f.locked && <div className="muted">Password-protected: fill it in Preview or Acrobat, not here.</div>}</td>
                <td>{f.who.map((w) => WHO[w]).join(', ')}</td>
                <td>{f.specialty.length ? f.specialty.map((k) => SPECIALTIES[k]).join('; ') : 'Any'}</td>
                <td><span className="badge">{FILE[f.file]}</span></td>
                <td>
                  <div className="actions">
                    <a className="button" href={f.url} target="_blank" rel="noopener noreferrer" aria-label={`${f.file === 'online' ? 'Open page' : 'Get form'}: ${f.payer}, ${f.title}`}>
                      {f.file === 'online' ? 'Open page' : 'Get form'}
                    </a>
                    {(f.file === 'pdf' || f.file === 'xlsx') && !f.locked && (
                      <button type="button" aria-label={`Fill it: ${f.payer}, ${f.title}`} onClick={() => onFill(f.file === 'pdf' ? 'pdf' : 'sheet')}>Fill it</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="empty">No form in the list matches. If the payer sent you a file, upload it in PDF Forms or Payer Spreadsheets.</p>}
    </section>
  );
}
