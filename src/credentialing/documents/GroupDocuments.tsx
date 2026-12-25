import { useLiveQuery } from 'dexie-react-hooks';
import { facilityChecklistOf, loadChecklistEdits } from '../checklists/store';
import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { GROUP_DOC_TYPES, type Location } from '../../core/model/types';
import { DocumentsChecklist } from '../checklists/DocumentsChecklist';
import { filesOf } from './store';

/** The papers of the group itself. Those its enrollment checklist already lists are left to that card. */
export function GroupDocuments({ location: l }: { location: Location }) {
  const edits = useLiveQuery(loadChecklistEdits, []) ?? {};
  const files = useLiveQuery(() => filesOf(l.location_id), [l.location_id]) ?? [];
  const listed = new Set(facilityChecklistOf(l, edits)?.items.map((i) => i.doc));
  const types = [...new Set([...GROUP_DOC_TYPES, ...l.documents.filter((d) => d.file_present).map((d) => d.doc_type), ...files.map((f) => f.doc_type)])].filter((t) => !listed.has(t));
  if (!types.length) return null;
  return (
    <DocumentsChecklist title="Group documents" types={types} docs={l.documents} owner={{ owner_type: 'location', owner_id: l.location_id }}
      onChange={(documents) => void db.locations.get(l.location_id).then((cur) => cur && upsert('locations', { ...cur, documents }, 'ui'))} />
  );
}
