import { useState } from 'react';
import { upsert } from '../db/repo';
import { GROUP_DOC_TYPES, type Location } from '../model/types';
import { DocumentsChecklist } from './DocumentsChecklist';
import { LOCATION_FIELDS } from './fields';

export function LocationEditor({ location, onClose }: { location: Location; onClose: () => void }) {
  const [draft, setDraft] = useState<Location>(location);
  const set = (k: keyof Location, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <form className="modal wide" role="dialog" aria-label="Edit location"
      onSubmit={async (e) => { e.preventDefault(); await upsert('locations', draft, 'ui'); onClose(); }}>
      <h2>{location.service_location_name || 'New location'}</h2>
      <div className="grid">
        {LOCATION_FIELDS.map((f) => (
          <label key={f.field}>{f.label}
            {f.kind === 'yesno'
              ? <select value={String(draft[f.field])} onChange={(e) => set(f.field, e.target.value)}><option value="">—</option><option>Yes</option><option>No</option></select>
              : <input value={String(draft[f.field] ?? '')} onChange={(e) => set(f.field, e.target.value)} />}
          </label>
        ))}
      </div>
      <DocumentsChecklist title="Group documents" types={GROUP_DOC_TYPES} docs={draft.documents}
        onChange={(documents) => setDraft((d) => ({ ...d, documents }))} />
      <div className="row-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit">Save location</button>
      </div>
    </form>
  );
}
