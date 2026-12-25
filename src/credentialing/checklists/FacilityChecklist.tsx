import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import type { Location } from '../../core/model/types';
import { DocumentsChecklist } from './DocumentsChecklist';
import { CardTitle } from '../../ui/topics';
import { ChecklistEditor } from './ChecklistEditor';
import { FACILITY_TYPES, guessFacility } from './facilities';
import { appliesIn, facilityChecklistOf, loadChecklistEdits } from './store';
import type { FacilityType } from './types';

/** Facts every facility application asks for that are still blank on this location. */
export function blankFacts(l: Location, t: FacilityType): string[] {
  const licensed = t.items.some((i) => i.need === 'required' && /license/i.test(i.doc) && appliesIn(i, l.service_state));
  const facts: Array<[string, unknown]> = [
    ['group legal name', l.group_name], ['group NPI', l.group_npi], ['Tax ID', l.ein_tin], ['service address', l.service_address_1],
    ['authorized signer', l.authorized_signer_name], ['credentialing contact', l.cred_contact_name],
    ...(licensed ? [['license number', l.group_license_number], ['license expiration', l.group_license_exp_date]] as Array<[string, unknown]> : []),
    ['liability carrier', l.group_malpractice_carrier], ['liability expiration', l.group_malpractice_exp_date],
    ...(t.clia ? [['CLIA number', l.clia_number]] as Array<[string, unknown]> : []),
    ['owners', (l.ownership_interests ?? []).length ? 'yes' : ''],
  ];
  return facts.filter(([, v]) => !String(v ?? '').trim()).map(([k]) => k);
}

/** For a facility that enrolls as itself: what payers ask for, what is on file, and what is still blank. */
export function FacilityChecklist({ location: l }: { location: Location }) {
  const edits = useLiveQuery(loadChecklistEdits, []) ?? {};
  const [editing, setEditing] = useState(false);
  const type = facilityChecklistOf(l, edits);
  const guess = type ? undefined : FACILITY_TYPES.find((t) => t.id === guessFacility(l.group_type));
  const patch = async (fn: (cur: Location) => Partial<Location>) => {
    const cur = await db.locations.get(l.location_id);
    if (cur) await upsert('locations', { ...cur, ...fn(cur) }, 'ui');
  };
  const setType = (id: string) => void patch(() => ({ facility_type: id }));
  const picker = (
    <div className="detail-row">
      <label>Facility type<select value={type?.id ?? ''} onChange={(e) => setType(e.target.value)}>
        <option value="">Does not enroll as itself</option>{FACILITY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      {guess && <button type="button" onClick={() => setType(guess.id)}>Use {guess.label}</button>}
      {type && <button type="button" onClick={() => setEditing(true)}>Edit checklist</button>}
      {!type && <span className="hint">For a hospital, lab, home health agency or other facility that enrolls under its own name. Pick the type to see what payers ask for.</span>}
    </div>
  );
  if (!type) return <section className="card" aria-label="Facility enrollment checklist"><CardTitle title="Facility enrollment checklist" />{picker}</section>;

  const items = [...type.items].sort((a, b) => Number(a.need !== 'required') - Number(b.need !== 'required'));
  const needed = items.filter((i) => i.need === 'required' && appliesIn(i, l.service_state));
  const have = needed.filter((i) => l.documents.some((d) => d.doc_type === i.doc && d.file_present)).length;
  const blanks = blankFacts(l, type);
  const tag = (doc: string) => {
    const i = items.find((x) => x.doc === doc)!;
    // "Needed" only where it is: a document for other states never looks missing here.
    return `${i.need === 'required' && appliesIn(i, l.service_state) ? 'Needed' : 'If it applies'}${i.states?.length ? ` in ${i.states.join(', ')}` : ''}`;
  };
  return (
    <div className="facility-list">
      <DocumentsChecklist title="Facility enrollment checklist" owner={{ owner_type: 'location', owner_id: l.location_id }} types={items.map((i) => i.doc)} docs={l.documents} tagFor={tag}
        onChange={(documents) => void patch(() => ({ documents }))}
        head={(
          <>
            {picker}
            <p className="hint">{have} of {needed.length} needed documents on file. Medicare form: {type.medicare}.</p>
            {blanks.length > 0 && <p className="hint">Still blank on this page: {blanks.join(', ')}.</p>}
          </>
        )} />
      {editing && <ChecklistEditor type={type} onClose={() => setEditing(false)} />}
    </div>
  );
}
