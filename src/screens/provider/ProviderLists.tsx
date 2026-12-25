import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';

/** Read-modify-write against the saved row, so two quick edits in a row never undo each other. */
async function patchList<K extends 'hospital_privileges' | 'taxonomies'>(id: string, key: K, fn: (l: NonNullable<Provider[K]>) => NonNullable<Provider[K]>, extra?: (l: NonNullable<Provider[K]>) => Partial<Provider>) {
  const p = await db.providers.get(id);
  if (!p) return;
  const next = fn((p[key] ?? []) as NonNullable<Provider[K]>);
  await upsert('providers', { ...p, [key]: next, ...(extra?.(next) ?? {}) }, 'ui');
}
import { newId } from '../../core/model/id';
import { digitsOnly } from '../../core/model/ssn';
import type { HospitalPrivilege, Provider, Taxonomy } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';
import { PlusIcon } from '../../ui/icons';

type Col<T> = [keyof T & string, string, ((v: string) => string)?];

const HOSP_COLS: Col<HospitalPrivilege>[] = [
  ['hospital_name', 'Hospital name'], ['hospital_npi', 'Hospital NPI', (v) => digitsOnly(v).slice(0, 10)],
  ['hospital_ein', 'Hospital EIN', (v) => digitsOnly(v).slice(0, 9)], ['hospital_address', 'Hospital address'],
];
const TAX_COLS: Col<Taxonomy>[] = [
  ['code', 'Taxonomy code', (v) => v.trim().toUpperCase()], ['desc', 'Description'], ['state', 'State', (v) => v.trim().toUpperCase().slice(0, 2)],
  ['license', 'License'],
];

/** Hospital / facility privileges (repeatable). NPI and EIN are kept digits only. */
export function HospitalPrivilegesEditor({ provider }: { provider: Provider }) {
  const list = provider.hospital_privileges ?? [];
  const edit = (fn: (l: HospitalPrivilege[]) => HospitalPrivilege[]) => void patchList(provider.provider_id, 'hospital_privileges', fn);
  return (
    <section className="card" aria-label="Hospital privileges">
      <CardTitle title="Hospital / facility privileges" />
      {list.length > 0 && (
        <table>
          <thead><tr>{HOSP_COLS.map(([, l]) => <th key={l}>{l}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((h, i) => (
              <tr key={h.id}>
                {HOSP_COLS.map(([k, l, clean]) => (
                  <td key={k}><input aria-label={`${l} ${i + 1}`} defaultValue={h[k]} key={h[k]}
                    onBlur={(e) => { const v = clean ? clean(e.target.value) : e.target.value; if (v !== h[k]) edit((l) => l.map((x) => (x.id === h.id ? { ...x, [k]: v } : x))); else e.target.value = v; }} /></td>
                ))}
                <td><button type="button" onClick={() => edit((l) => l.filter((x) => x.id !== h.id))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.some((h) => h.hospital_npi && h.hospital_npi.length !== 10) && <p className="hint warning">A hospital NPI should be 10 digits.</p>}
      <button type="button" onClick={() => edit((l) => [...l, { id: newId(), hospital_name: '', hospital_npi: '', hospital_ein: '', hospital_address: '' }])}><PlusIcon />Add hospital</button>
    </section>
  );
}

/** NPPES / CMS taxonomies. Marking one primary also sets the provider's primary taxonomy. */
export function TaxonomiesEditor({ provider }: { provider: Provider }) {
  const list = provider.taxonomies ?? [];
  const edit = (fn: (l: Taxonomy[]) => Taxonomy[]) => void patchList(provider.provider_id, 'taxonomies', fn, (l) => {
    const primary = l.find((t) => t.primary);
    return primary ? { taxonomy_primary: primary.code } : {};
  });
  return (
    <section className="card" aria-label="Taxonomies">
      <CardTitle title="Taxonomies (NPPES)" />
      {list.length > 0 && (
        <table>
          <thead><tr>{TAX_COLS.map(([, l]) => <th key={l}>{l}</th>)}<th>Primary</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((t, i) => (
              <tr key={t.id}>
                {TAX_COLS.map(([k, l, clean]) => (
                  <td key={k}><input aria-label={`${l} ${i + 1}`} defaultValue={String(t[k])} key={String(t[k])}
                    onBlur={(e) => { const v = clean ? clean(e.target.value) : e.target.value; if (v !== t[k]) edit((l) => l.map((x) => (x.id === t.id ? { ...x, [k]: v } : x))); }} /></td>
                ))}
                <td><input type="radio" name={`tax-primary-${provider.provider_id}`} aria-label={`Primary taxonomy ${i + 1}`} checked={t.primary}
                  onChange={() => edit((l) => l.map((x) => ({ ...x, primary: x.id === t.id })))} /></td>
                <td><button type="button" onClick={() => edit((l) => l.filter((x) => x.id !== t.id))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => edit((l) => [...l, { id: newId(), code: '', desc: '', state: '', license: '', primary: !l.length }])}><PlusIcon />Add taxonomy</button>
    </section>
  );
}
