import { providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PROVIDER_TYPES, guessType } from '../../credentialing/checklists/catalog';
import { db } from '../../core/db/db';
import { cleanState } from '../../core/model/credentials';
import { blankCaqhProfile, blankProvider } from '../../core/model/factories';
import { newId } from '../../core/model/id';
import { digitsOnly } from '../../core/model/ssn';
import { isTerminated, type Location, type Provider } from '../../core/model/types';
import { findKnown, locationLabel, money } from '../../imports/providers/plan';
import { addProvider } from '../../imports/providers/save';
import { DateInput } from '../../ui/DateInput';
import { useFieldError } from '../../ui/field-error';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { isValidNpi } from '../../core/validation/npi';

type Field = keyof Provider & string;
interface Item { field: Field; label: string; kind?: 'date' | 'state' | 'money' }
const NAME: Item[] = [
  { field: 'legal_last_name', label: 'Last name' }, { field: 'legal_first_name', label: 'First name' }, { field: 'middle_name', label: 'Middle name' },
  { field: 'degree', label: 'Degree' }, { field: 'dob', label: 'Date of birth', kind: 'date' },
];
const WORK: Item[] = [{ field: 'primary_specialty', label: 'Primary specialty' }, { field: 'taxonomy_primary', label: 'Primary taxonomy' }];
const LICENSE: Item[] = [
  { field: 'primary_license_state', label: 'License state', kind: 'state' }, { field: 'primary_license_number', label: 'License number' },
  { field: 'primary_license_exp', label: 'License expiration', kind: 'date' }, { field: 'dea_number', label: 'DEA number' },
  { field: 'dea_state', label: 'DEA state', kind: 'state' }, { field: 'dea_exp', label: 'DEA expiration', kind: 'date' },
];
const MALPRACTICE: Item[] = [
  { field: 'malpractice_carrier', label: 'Carrier' }, { field: 'malpractice_policy_no', label: 'Policy number' }, { field: 'malpractice_per_claim', label: 'Per claim', kind: 'money' },
  { field: 'malpractice_aggregate', label: 'Aggregate', kind: 'money' }, { field: 'malpractice_exp', label: 'Expiration', kind: 'date' },
];
type Draft = Record<string, string>;

/** Add one provider by hand, with or without a CAQH profile. Only the name is needed to save. */
export function AddProvider({ locations, locationId, onClose, onAdded, onImport }: {
  locations: Location[]; locationId: string; onClose: () => void;
  /** After a save. The window closes itself unless the user is adding another. */
  onAdded: (providerId: string) => void;
  onImport: () => void;
}) {
  const providers = useLiveQuery(() => db.providers.toArray(), []) ?? [];
  const [d, setD] = useState<Draft>({});
  const [noCaqh, setNoCaqh] = useState(true);
  const [at, setAt] = useState<string[]>(locationId && !locations.some((l) => l.location_id === locationId && isTerminated(l)) ? [locationId] : []);
  const { error, fail, clear, mark, message } = useFieldError();
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const another = useRef(false);
  const lastId = useRef('');
  useUnsaved(Object.values(d).some((v) => v.trim()));
  useEffect(() => first.current?.focus(), []);

  const get = (k: string) => (d[k] ?? '').trim();
  const set = (k: string, v: string) => { setD((c) => ({ ...c, [k]: v })); clear(); };
  const npi = get('individual_npi').replace(/[\s-]/g, '');
  const npiBad = npi.length > 0 && !isValidNpi(npi);
  const caqh = noCaqh ? '' : digitsOnly(get('caqh_id'));
  const known = (get('legal_last_name') && get('legal_first_name')) || npi || caqh
    ? findKnown({ individual_npi: npi, caqh_id: caqh, legal_last_name: get('legal_last_name'), legal_first_name: get('legal_first_name') }, providers) : null;
  const guess = d.provider_type ? undefined : PROVIDER_TYPES.find((t) => t.id === guessType(get('degree'), '', get('primary_specialty')));
  // After "Save and add another", Close still opens the last one saved.
  const finish = () => { if (lastId.current) onAdded(lastId.current); onClose(); };
  const close = () => { if (confirmDiscard()) finish(); };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const more = another.current;
    another.current = false;
    if (!get('legal_last_name') || !get('legal_first_name')) return fail('Enter the last name and the first name.', ...['legal_last_name', 'legal_first_name'].filter((k) => !get(k)));
    if (npiBad) return fail('This NPI is not valid. Check the digits, or leave it blank for now.', 'individual_npi');
    if (known?.sure) return fail(`${providerName(known.provider)} is already in the app with this number.`);
    const typed = Object.fromEntries([...NAME, ...WORK, ...LICENSE, ...MALPRACTICE].map(({ field, kind }) => [field, kind === 'money' ? money(get(field)) : kind === 'state' ? cleanState(get(field)) : get(field)]).filter(([, v]) => v));
    const values = { ...typed, ...(npi ? { individual_npi: npi } : {}), ...(caqh ? { caqh_id: caqh } : {}) };
    const id = newId();
    const provider: Provider = {
      ...blankProvider(id), ...values, ...(d.provider_type ? { provider_type: d.provider_type } : {}), ...(noCaqh ? { no_caqh: true } : {}),
      ...(get('email') || get('cell_phone') ? { caqh_profile: { ...blankCaqhProfile(), email: get('email'), cell_phone: get('cell_phone') } } : {}),
      field_confidence: Object.fromEntries(Object.keys(values).map((k) => [k, 'confirmed' as const])),
    };
    setBusy(true);
    try {
      await db.transaction('rw', db.providers, db.assignments, db.audit_log, () => addProvider(provider, at, 'ui'));
    } catch (err) {
      return fail(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
    lastId.current = id;
    if (!more) return finish();
    setAdded((a) => [...a, providerName(provider)]);
    setD({});
    first.current?.focus();
  };

  const input = ({ field, label, kind }: Item, needed = false) => (
    <label key={field}><span>{label}{needed && <span className="needed"> (needed)</span>}</span>
      {kind === 'date' ? <DateInput key={`${field}${added.length}`} value={d[field] ?? ''} onChange={(v) => set(field, v)} />
        : <input ref={field === 'legal_last_name' ? first : undefined} aria-required={needed || undefined} {...mark(field)} value={d[field] ?? ''} maxLength={kind === 'state' ? 2 : undefined}
            placeholder={kind === 'state' ? 'TX' : undefined} onChange={(e) => set(field, e.target.value)} />}
    </label>
  );
  return (
    <Modal label="Add provider" onClose={close} className="wide form-modal add-provider" onSubmit={(e) => void save(e)}>
      <div className="jump-head">
        <h2>Add Provider</h2>
        <ol className="imp-steps plain" aria-label="How it works">
          <li><span aria-hidden="true">1</span>Type the name. The rest can wait.</li>
          <li><span aria-hidden="true">2</span>Tick where they work.</li>
          <li><span aria-hidden="true">3</span>Save. Then finish the rest on their page.</li>
        </ol>
      </div>
      {added.length > 0 && <p role="status" className="hint">Saved {added.at(-1)}. {added.length > 1 && `${added.length} added so far. `}Type the next one.</p>}
      <div className="form-sections">
        <div className="form-section">
          <h3>Provider</h3>
          {NAME.map((f, i) => input(f, i < 2))}
          <label>Provider type
            <select value={d.provider_type ?? ''} onChange={(e) => set('provider_type', e.target.value)}>
              <option value="">Not set</option>{PROVIDER_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {guess && <button type="button" className="quiet add-guess" onClick={() => set('provider_type', guess.id)}>Use {guess.label}</button>}
          {WORK.map((f) => input(f))}
          <label>Email<input type="email" value={d.email ?? ''} onChange={(e) => set('email', e.target.value)} /></label>
          <label>Cell phone<input type="tel" value={d.cell_phone ?? ''} onChange={(e) => set('cell_phone', e.target.value)} /></label>
        </div>
        <div className="form-section">
          <h3>IDs</h3>
          <label>Individual NPI<input inputMode="numeric" aria-invalid={npiBad || undefined} {...mark('individual_npi')} value={d.individual_npi ?? ''} onChange={(e) => set('individual_npi', e.target.value)} /></label>
          <label className="same-as"><span><input type="checkbox" checked={noCaqh} onChange={(e) => setNoCaqh(e.target.checked)} /> No CAQH profile</span></label>
          {!noCaqh && <label>CAQH ID<input inputMode="numeric" value={d.caqh_id ?? ''} onChange={(e) => set('caqh_id', e.target.value)} /></label>}
        </div>
        <div className="form-section">
          <h3>Locations</h3>
          {!locations.length && <p className="hint">None yet. You can add one later.</p>}
          {locations.filter((l) => !isTerminated(l)).map((l) => (
            <label key={l.location_id} className="same-as"><span><input type="checkbox" checked={at.includes(l.location_id)}
              onChange={(e) => setAt((c) => (e.target.checked ? [...c, l.location_id] : c.filter((x) => x !== l.location_id)))} /> {locationLabel(l)}</span></label>
          ))}
        </div>
        <div className="form-section"><h3>License &amp; DEA</h3>{LICENSE.map((f) => input(f))}</div>
        <div className="form-section"><h3>Malpractice</h3>{MALPRACTICE.map((f) => input(f))}</div>
      </div>
      {known && !error && <p className="hint" role="status">{known.sure ? 'Already in the app: ' : 'Looks like '}<b>{providerName(known.provider)}{known.provider.individual_npi && `, NPI ${known.provider.individual_npi}`}{isTerminated(known.provider) && ' (terminated)'}</b>{known.sure ? '.' : '. Save only if this is someone else.'}</p>}
      {message}
      <div className="row-actions form-foot">
        <button type="button" className="quiet add-many" onClick={() => { if (confirmDiscard()) onImport(); }}>Many to add? Import a list</button>
        <button type="button" onClick={close}>{added.length ? 'Close' : 'Cancel'}</button>
        <button type="submit" disabled={busy} onClick={() => { another.current = true; }}>Save and add another</button>
        <button type="submit" className="primary" disabled={busy} onClick={() => { another.current = false; }}>Save provider</button>
      </div>
    </Modal>
  );
}
