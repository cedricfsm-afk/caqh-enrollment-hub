import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { GROUP_DOC_TYPES, type CaqhPracticeLocation, type Location } from '../../core/model/types';
import { confirmLocationDefault, defaultText, isLocationDefault } from '../../core/model/defaults';
import { LOCATION_DEFAULTS } from '../../core/model/factories';
import { applySameAsService, locationPatch, planFill, type FillConflict } from '../../imports/caqh/caqh-fill';
import { DocumentsChecklist } from '../../credentialing/checklists/DocumentsChecklist';
import { GROUP_TYPES, LOCATION_FIELDS, LOCATION_SECTIONS, type FieldDef } from '../../core/model/fields';
import { SectionNav } from '../../ui/SectionNav';
import { CardTitle } from '../../ui/topics';
import { OwnershipEditor } from './OwnershipEditor';
import { changedGroupFields, copyTargets, type CopyTarget } from './copy-group';
import { changeInEdit, whoToTell } from '../../credentialing/changes/rules';
import { ReportChangeDialog } from '../../credentialing/changes/ReportChangeDialog';
import { todayIso } from '../../core/model/dates';
import { CopyToLocations } from './CopyToLocations';
import { DateInput } from '../../ui/DateInput';
import { DefaultTag } from '../../ui/DefaultTag';
import { digitsOnly } from '../../core/model/ssn';
import { ScheduleEditor } from './ScheduleEditor';
import { FillConflicts } from '../../imports/shared/FillConflicts';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';

/** Fields the "Same as service location" boxes fill in. */
const COPIED: Record<'billing_address_same' | 'correspondence_address_same', Array<keyof Location>> = {
  billing_address_same: ['billing_address_1', 'billing_city', 'billing_state', 'billing_zip'],
  correspondence_address_same: ['correspondence_address_1', 'correspondence_city', 'correspondence_state', 'correspondence_zip'],
};
const SAME_LABEL = { billing_address_same: 'Billing', correspondence_address_same: 'Correspondence' };

/** Marks defaulted fields as the user's own once they are edited or filled from CAQH. */
const confirming = (l: Location, fields: string[]): Location => {
  const add = fields.filter((f) => f in LOCATION_DEFAULTS);
  return add.length ? { ...l, confirmed_defaults: [...new Set([...(l.confirmed_defaults ?? []), ...add])] } : l;
};

/** The same sections, in the same order, as the Facility Info screen. Anything not placed there still shows, under Other. */
const FORM_SECTIONS = [...LOCATION_SECTIONS, { title: 'Other', fields: LOCATION_FIELDS.map((f) => f.field).filter((f) => !LOCATION_SECTIONS.some((s) => s.fields.includes(f))) }]
  .map((s) => ({ title: s.title, fields: s.fields.flatMap((f) => LOCATION_FIELDS.find((x) => x.field === f) ?? []) }))
  .filter((s) => s.fields.length);

interface Choice { key: string; label: string; loc: CaqhPracticeLocation }

export function LocationEditor({ location, onClose }: { location: Location; onClose: () => void }) {
  const [draft, setDraft] = useState<Location>(location);
  const [conflicts, setConflicts] = useState<{ list: FillConflict[]; patch: Record<string, string> } | null>(null);
  const [filled, setFilled] = useState('');
  const [offer, setOffer] = useState<{ saved: Location; targets: CopyTarget[] } | null>(null);
  const [report, setReport] = useState<{ location: Location; kind: string; what: string } | null>(null);
  useUnsaved(!offer && !report && JSON.stringify(draft) !== JSON.stringify(location));
  const cancel = () => { if (confirmDiscard()) onClose(); };
  const saved = useLiveQuery(async () => !!(await db.locations.get(location.location_id)), [location.location_id]);
  const providers = useLiveQuery(() => db.providers.toArray(), []) ?? [];
  const choices: Choice[] = providers.flatMap((p) => p.caqh_practice_locations.map((loc, i) => ({
    key: `${p.provider_id}:${i}`, loc,
    label: `${loc.name} — ${[loc.address_1, loc.city].filter(Boolean).join(', ')} (${[p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'provider'})`,
  })));

  const set = (k: keyof Location, v: string) => setDraft((d) => confirming({ ...d, [k]: k === 'ein_tin' ? digitsOnly(v) : v }, [k]));
  const shown = applySameAsService(draft);
  const locked = new Set<keyof Location>(Object.entries(COPIED).flatMap(([flag, fs]) => (draft[flag as keyof Location] === 'Yes' ? fs : [])));

  function fillFrom(key: string) {
    const c = choices.find((x) => x.key === key)?.loc;
    if (!c) return;
    const patch = locationPatch(c);
    const plan = planFill(draft, patch);
    // CAQH states these itself, also where it agrees with the default.
    const asked = new Set(plan.conflicts.map((x) => x.field));
    setDraft((d) => confirming({ ...d, ...plan.updates } as Location, (Object.keys(patch) as Array<keyof Location>).filter((k) => !asked.has(k))));
    setConflicts(plan.conflicts.length ? { list: plan.conflicts, patch } : null);
    const n = Object.keys(plan.updates).length;
    setFilled(`Filled ${n} field${n === 1 ? '' : 's'} from CAQH${plan.conflicts.length ? `; ${plan.conflicts.length} already had a value` : ''}.`);
  }

  async function save() {
    const next = applySameAsService({ ...draft, ein_tin: digitsOnly(draft.ein_tin) });
    const before = await db.locations.get(next.location_id);
    await upsert('locations', next, 'ui');
    const targets = before ? copyTargets(next, changedGroupFields(before, next), await db.locations.toArray()) : [];
    const change = before && changeInEdit(before, next);
    const tell = change && whoToTell({ location: next }, change.kind, todayIso(), {
      providers, locations: await db.locations.toArray(), enrollments: await db.enrollments.toArray(), payers: await db.payers.toArray(),
    }).some((n) => n.id !== 'nppes');
    if (tell) setReport({ location: next, ...change });
    if (targets.length) setOffer({ saved: next, targets }); else if (!tell) onClose();
  }

  const field = (f: FieldDef<Location>) => {
      if (f.field === 'billing_address_same' || f.field === 'correspondence_address_same') {
        const flag = f.field;
        return (
          <label key={flag} className="same-as">
            <span><input type="checkbox" checked={draft[flag] === 'Yes'} onChange={(e) => set(flag, e.target.checked ? 'Yes' : 'No')} />
              {' '}{SAME_LABEL[flag]} same as service location</span>
          </label>
        );
      }
      if (f.field === 'group_type') {
        return (
          <label key={f.field}>{f.label}
            <input list="group-types" value={String(draft.group_type ?? '')} onChange={(e) => set('group_type', e.target.value)} />
            <datalist id="group-types">{GROUP_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          </label>
        );
      }
      return (
        <div key={f.field} className="loc-field">
        <label>{f.label}
          {f.kind === 'yesno'
            ? <select value={String(draft[f.field] ?? '')} onChange={(e) => set(f.field, e.target.value)}><option value="">—</option><option>Yes</option><option>No</option></select>
            : f.kind === 'list'
              ? <input value={(draft[f.field] as string[] | undefined ?? []).join(', ')}
                  onChange={(e) => setDraft((d) => confirming({ ...d, [f.field]: e.target.value.split(',').map((x) => x.trimStart()) }, [f.field]))}
                  onBlur={() => setDraft((d) => ({ ...d, [f.field]: ((d[f.field] as string[] | undefined) ?? []).map((x) => x.trim()).filter(Boolean) }))} />
            : f.kind === 'date'
              ? <DateInput value={String(draft[f.field] ?? '')} onChange={(v) => set(f.field, v)} />
              : <input value={String(shown[f.field] ?? '')} readOnly={locked.has(f.field)} onChange={(e) => set(f.field, e.target.value)} />}
        </label>
        {isLocationDefault(draft, f.field) && (
          <DefaultTag label={f.label} value={defaultText(`location.${f.field}`)} blank={!String(draft[f.field] ?? '')}
            onConfirm={() => setDraft((d) => (isLocationDefault(d, f.field) ? confirmLocationDefault(d, f.field) : d))} />
        )}
        </div>
      );
  };

  if (offer) return <CopyToLocations saved={offer.saved} targets={offer.targets} onClose={() => (report ? setOffer(null) : onClose())} />;
  if (report) return <ReportChangeDialog start={{ location_id: report.location.location_id, kind: report.kind, what: report.what }} saved onClose={onClose} />;
  return (
    <Modal label="Edit location" onClose={cancel} className="wide has-jump form-modal"
      onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="jump-head">
        <h2>{location.service_location_name || 'New location'}</h2>
        <SectionNav label="Jump to a section of this form" />
      </div>
      {choices.length > 0 && (
        <div className="caqh-fill">
          <label>Fill from CAQH practice location
            <select value="" onChange={(e) => fillFrom(e.target.value)}>
              <option value="">Choose a practice location…</option>
              {choices.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
          {filled && <p role="status" className="hint">{filled}</p>}
          {conflicts && (
            <FillConflicts conflicts={conflicts.list} onKeep={() => setConflicts(null)}
              onApply={(fields) => { setDraft((d) => confirming({ ...d, ...Object.fromEntries(fields.map((f) => [f, conflicts.patch[f]])) }, fields)); setConflicts(null); }} />
          )}
        </div>
      )}
      <div className="form-sections">
        {FORM_SECTIONS.map((sec) => (
          <div key={sec.title} className="form-section">
            <CardTitle title={sec.title} />
            {sec.fields.map(field)}
          </div>
        ))}
      </div>
      <ScheduleEditor value={draft.schedule} onChange={(schedule) => setDraft((d) => ({ ...d, schedule }))} />
      <OwnershipEditor value={draft.ownership_interests} onChange={(ownership_interests) => setDraft((d) => ({ ...d, ownership_interests }))} />
      <DocumentsChecklist title="Group documents" types={GROUP_DOC_TYPES} docs={draft.documents} unsaved owner={saved ? { owner_type: 'location', owner_id: location.location_id } : undefined}
        onChange={(documents) => setDraft((d) => ({ ...d, documents }))} />
      <div className="row-actions form-foot">
        <button type="button" onClick={cancel}>Cancel</button>
        <button type="submit" className="primary">Save location</button>
      </div>
    </Modal>
  );
}
