import { useState, type FormEvent } from 'react';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { fmtDate, fmtMonth, parseMonth } from '../../core/model/dates';
import { blankCaqhProfile } from '../../core/model/factories';
import { REFERENCE_OUTCOMES, TRAINING_KINDS, type CaqhEducation, type CaqhProfile, type PostgradTraining, type Provider, type Reference } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';
import { Modal } from '../../ui/Modal';
import { CardTitle } from '../../ui/topics';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { PlusIcon } from '../../ui/icons';

/** Read-modify-write of the saved row, so two quick edits never undo each other. */
export async function patchProfile(id: string, fn: (c: CaqhProfile, p: Provider) => Partial<CaqhProfile>, also?: (c: CaqhProfile, p: Provider) => Partial<Provider>): Promise<void> {
  const p = await db.providers.get(id);
  if (!p) return;
  const cur = p.caqh_profile ?? blankCaqhProfile();
  const next = { ...cur, ...fn(cur, p) };
  await upsert('providers', { ...p, caqh_profile: next, ...also?.(next, p) }, 'ui');
}

interface Item<T> { field: keyof T & string; label: string; kind?: 'month' | 'date' | 'yesno' | 'state'; options?: readonly string[]; needed?: boolean; hint?: string; clean?: (v: string) => string }
export interface ListSpec<T> { what: string; items: Item<T>[]; blank: T; columns: Array<[label: string, get: (x: T) => string]>; name: (x: T) => string }

const ADDRESS = [
  { field: 'address_1', label: 'Address' }, { field: 'address_2', label: 'Address line 2' }, { field: 'city', label: 'City' },
  { field: 'state', label: 'State/country', kind: 'state' }, { field: 'zip', label: 'ZIP' },
] as const;
const NO_ADDRESS = { address_1: '', address_2: '', city: '', state: '', zip: '' };
const years = (x: { start: string; end: string }) => (x.start || x.end ? `${fmtMonth(x.start) || '?'} to ${fmtMonth(x.end) || 'now'}` : '');

/** Add or change one entry. */
function EntryDialog<T extends object>({ spec, value, isNew, onSave, onClose }: { spec: ListSpec<T>; value: T; isNew: boolean; onSave: (v: T) => Promise<void>; onClose: () => void }) {
  const start = Object.fromEntries(spec.items.map((i) => { const v = String((value as Record<string, unknown>)[i.field] ?? ''); return [i.field, i.kind === 'month' ? fmtMonth(v) : v]; }));
  const [d, setD] = useState<Record<string, string>>(start);
  const [error, setError] = useState('');
  useUnsaved(JSON.stringify(d) !== JSON.stringify(start));
  const close = () => { if (confirmDiscard()) onClose(); };
  const set = (k: string, v: string) => { setD((c) => ({ ...c, [k]: v })); setError(''); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    const out: Record<string, string> = {};
    for (const i of spec.items) {
      const v = i.clean ? i.clean(d[i.field]) : d[i.field].trim();
      if (i.needed && !v) return setError(`Enter the ${i.label.toLowerCase()}.`);
      const m = i.kind === 'month' ? parseMonth(v) : v;
      if (m === null) return setError(`${i.label}: use MM/YYYY, like 07/2015.`);
      // Two letters are a state code; anything longer is a country.
      out[i.field] = i.kind === 'state' && /^[a-z]{2}$/i.test(m) ? m.toUpperCase() : m;
    }
    if (out.start && out.end && out.end < out.start) return setError('The end is before the start. Check the dates.');
    await onSave({ ...value, ...out } as T);
    onClose();
  }
  const title = `${isNew ? 'Add' : 'Edit'} ${spec.what}`;
  return (
    <Modal label={title} onClose={close} className="wide" onSubmit={(e) => void submit(e)}>
      <h2>{title}</h2>
      <div className="grid beside entry-grid">
        {spec.items.map((i) => (
          <label key={i.field}><span>{i.label}{i.needed && <span className="needed"> (needed)</span>}</span>
            {i.kind === 'yesno' || i.options
              ? <select value={d[i.field]} onChange={(e) => set(i.field, e.target.value)}><option value="">Not set</option>{(i.options ?? ['Yes', 'No']).map((o) => <option key={o}>{o}</option>)}</select>
              : i.kind === 'date' ? <DateInput value={d[i.field]} onChange={(v) => set(i.field, v)} />
                : <input value={d[i.field]} placeholder={i.kind === 'month' ? 'MM/YYYY' : i.hint} onChange={(e) => set(i.field, e.target.value)} />}
          </label>
        ))}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row-actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary">Save {spec.what}</button>
      </div>
    </Modal>
  );
}

/** A short table of entries, each opened in a window to edit. Forms fill in this order. */
export function EntryList<T extends object>({ spec, list, first, onEdit }: { spec: ListSpec<T>; list: T[]; first?: Partial<T>; onEdit: (fn: (l: T[]) => T[]) => Promise<void> }) {
  const [open, setOpen] = useState<number | null>(null);
  const save = (v: T) => onEdit((l) => (open === list.length ? [...l, v] : l.map((x, n) => (n === open ? v : x))));
  return (
    <>
      {list.length > 0 && (
        <table>
          <thead><tr>{spec.columns.map(([l]) => <th key={l}>{l}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{list.map((x, i) => (
            <tr key={`${i}${spec.name(x)}`}>
              {spec.columns.map(([l, get]) => <td key={l}>{get(x)}</td>)}
              <td className="cell-end">
                {i > 0 && <button type="button" className="quiet" aria-label={`Move ${spec.name(x)} up`} onClick={() => void onEdit((l) => l.map((y, n) => (n === i - 1 ? l[i] : n === i ? l[i - 1] : y)))}>Move up</button>}
                <button type="button" className="quiet" aria-label={`Edit ${spec.name(x)}`} onClick={() => setOpen(i)}>Edit</button>
                <button type="button" className="quiet" aria-label={`Remove ${spec.name(x)}`} onClick={() => void onEdit((l) => l.filter((_, n) => n !== i))}>Remove</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <button type="button" onClick={() => setOpen(list.length)}><PlusIcon />Add {spec.what}</button>
      {open !== null && <EntryDialog spec={spec} isNew={open === list.length} value={list[open] ?? { ...spec.blank, ...(list.length ? {} : first) }} onSave={save} onClose={() => setOpen(null)} />}
    </>
  );
}

const SCHOOL: ListSpec<CaqhEducation> = {
  what: 'school', name: (e) => e.school,
  blank: { ...NO_ADDRESS, school: '', degree: '', start: '', end: '', graduation_date: '', completed: '', manual: true },
  items: [
    { field: 'school', label: 'School', needed: true }, { field: 'degree', label: 'Degree', hint: 'MD, MSN, MSW' }, { field: 'start', label: 'Start', kind: 'month' }, { field: 'end', label: 'End', kind: 'month' },
    { field: 'graduation_date', label: 'Graduation', kind: 'date' }, { field: 'completed', label: 'Finished', kind: 'yesno' }, ...ADDRESS,
  ],
  columns: [['School', (e) => e.school], ['Degree', (e) => e.degree], ['Dates', years], ['City', (e) => [e.city, e.state].filter(Boolean).join(', ')]],
};
const TRAINING: ListSpec<PostgradTraining> = {
  what: 'training', name: (t) => [t.kind, t.institution].filter(Boolean).join(', '),
  blank: { ...NO_ADDRESS, kind: '', specialty: '', institution: '', start: '', end: '', completed: '', director: '', current_director: '' },
  items: [
    { field: 'institution', label: 'Institution', needed: true }, { field: 'kind', label: 'Type', options: TRAINING_KINDS, needed: true }, { field: 'specialty', label: 'Specialty' },
    { field: 'start', label: 'Start', kind: 'month' }, { field: 'end', label: 'End', kind: 'month' }, { field: 'completed', label: 'Finished', kind: 'yesno' },
    { field: 'director', label: 'Director then' }, { field: 'current_director', label: 'Director now' }, ...ADDRESS,
  ],
  columns: [['Type', (t) => t.kind], ['Institution', (t) => t.institution], ['Specialty', (t) => t.specialty], ['Dates', years], ['Finished', (t) => t.completed]],
};
const referenceState = (r: Reference) => (r.received_on ? `Received ${fmtDate(r.received_on)}${r.outcome ? `, ${r.outcome.toLowerCase()}` : ''}` : r.outcome || (r.asked_on ? `Asked ${fmtDate(r.asked_on)}` : 'Not asked'));
const REFERENCE: ListSpec<Reference> = {
  what: 'reference', name: (r) => r.name,
  blank: { ...NO_ADDRESS, name: '', title: '', phone: '', fax: '', email: '', manual: true },
  items: [{ field: 'name', label: 'Name', needed: true }, { field: 'title', label: 'Title', hint: 'MD, Medical Director' }, { field: 'phone', label: 'Phone' }, { field: 'fax', label: 'Fax' }, { field: 'email', label: 'Email' }, ...ADDRESS,
    { field: 'asked_on', label: 'Asked on', kind: 'date' }, { field: 'received_on', label: 'Received on', kind: 'date' }, { field: 'outcome', label: 'Answer', options: REFERENCE_OUTCOMES }],
  columns: [['Name', (r) => r.name], ['Title', (r) => r.title], ['Phone', (r) => r.phone], ['Email', (r) => r.email], ['Letter', referenceState]],
};
/** An edit here counts as typed in, so the next CAQH import keeps the entry. */
const typed = <T extends { manual?: boolean }>(before: T[], after: T[]): T[] => after.map((x) => (before.includes(x) ? x : { ...x, manual: true }));

/** Every school and training program. Fills the blank school and year boxes of the Board & education card too. */
export function EducationCard({ provider: p }: { provider: Provider }) {
  const c = p.caqh_profile;
  const schools = c?.education ?? [], training = c?.training ?? [];
  return (
    <section className="card" aria-label="Education and training">
      <CardTitle title="Education & training" />
      <div className="state-list">
        <h4>Schools</h4>
        <p className="hint">Put the main professional degree first. Forms fill in this order.</p>
        <EntryList spec={SCHOOL} list={schools} first={{ school: p.medical_school, degree: p.degree }}
          onEdit={(fn) => patchProfile(p.provider_id, (x) => ({ education: typed(x.education, fn(x.education)) }), (x, cur) => {
            const main = x.education[0];
            if (!main) return {};
            return {
              ...(cur.medical_school ? {} : { medical_school: main.school }),
              ...(cur.graduation_year ? {} : { graduation_year: (main.graduation_date || (main.completed === 'No' ? '' : main.end)).slice(0, 4) }),
            };
          })} />
      </div>
      <div className="state-list">
        <h4>Internships, residencies and fellowships</h4>
        <p className="hint">Skip this if the profession has none.</p>
        <EntryList spec={TRAINING} list={training}
          onEdit={(fn) => patchProfile(p.provider_id, (x) => ({ training: fn(x.training ?? []) }), (x, cur) => {
            const done = (x.training ?? []).filter((t) => t.kind === 'Residency' && t.completed === 'Yes' && t.end).map((t) => t.end).sort().at(-1);
            return !cur.residency_completion_year && done ? { residency_completion_year: done.slice(0, 4) } : {};
          })} />
      </div>
    </section>
  );
}

/** Most applications ask for three people who know the provider's work. */
export const REFERENCES_WANTED = 3;
export function ReferencesCard({ provider: p }: { provider: Provider }) {
  const list = p.caqh_profile?.references ?? [];
  return (
    <section className="card" aria-label="References">
      <CardTitle title="References" />
      <p className="hint">Most applications ask for {REFERENCES_WANTED} people in the same field who know the provider&rsquo;s work, not relatives.{list.length > 0 && list.length < REFERENCES_WANTED ? ` ${list.length} so far.` : ''}</p>
      <EntryList spec={REFERENCE} list={list} onEdit={(fn) => patchProfile(p.provider_id, (x) => ({ references: typed(x.references, fn(x.references)) }))} />
    </section>
  );
}
