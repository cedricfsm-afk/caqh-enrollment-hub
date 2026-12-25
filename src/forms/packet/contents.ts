import { facilityDocs, requiredDocs, type ChecklistEdits } from '../../credentialing/checklists/store';
import type { FileOwner } from '../../credentialing/documents/store';
import { GROUP_DOC_TYPES, type Enrollment, type Location, type Payer, type Provider, type StoredFile } from '../../core/model/types';
import { evaluateReadiness } from '../../credentialing/readiness/engine';

/** One line of the document list: a file, or a document that is needed and has no file. */
export interface PacketDoc {
  key: string;
  doc_type: string;
  owner: FileOwner;
  needed: boolean;
  file: StoredFile | null;
  /** Past the expiration date on its document line. */
  expired: boolean;
}

const isGroupDoc = (t: string) => (GROUP_DOC_TYPES as readonly string[]).includes(t);

/** Every document the app's rules, the payer and the checklists ask for, whether it is on file or not. */
export function neededDocs(provider: Provider | null, location: Location | null, payer: Payer | null, edits: ChecklistEdits, enrollment?: Enrollment): string[] {
  const own = payer?.required_docs ?? [];
  if (!provider) return [...new Set([...(location ? facilityDocs(location, edits) : []), ...own])];
  const list = requiredDocs(provider, location?.service_state ?? '', edits);
  if (!location || !payer) return [...new Set([...list, ...own])];
  // The rules only say what is missing, so ask them about a record with nothing on file.
  const { findings } = evaluateReadiness({ ...provider, documents: [] }, { ...location, documents: [] }, payer, { enrollment, checklistDocs: list });
  return [...new Set(findings.filter((f) => f.rule.startsWith('doc.')).map((f) => f.rule.slice(4)))];
}

/** Needed documents first, each with its newest file, then everything else that is attached. */
export function packetDocs(o: { provider: Provider | null; location: Location | null; needed: string[]; files: StoredFile[]; today: string }): PacketDoc[] {
  const { provider, location, needed, files, today } = o;
  const row = (doc_type: string, owner: FileOwner, file: StoredFile | null, isNeeded: boolean): PacketDoc => {
    const docs = owner.owner_type === 'provider' ? provider?.documents : location?.documents;
    const until = docs?.find((d) => d.doc_type === doc_type)?.expires_on;
    return { key: file?.file_id ?? `none:${doc_type}`, doc_type, owner, needed: isNeeded, file, expired: !!until && until < today };
  };
  const used = new Set<string>();
  const first = needed.flatMap((doc_type): PacketDoc[] => {
    const group = !provider || (isGroupDoc(doc_type) && !!location);
    const owner: FileOwner = group ? { owner_type: 'location', owner_id: location?.location_id ?? '' } : { owner_type: 'provider', owner_id: provider.provider_id };
    if (!owner.owner_id) return [];
    const file = files.find((f) => f.owner_id === owner.owner_id && f.doc_type === doc_type) ?? null;
    if (file) used.add(file.file_id);
    return [row(doc_type, owner, file, true)];
  });
  const rest = files.filter((f) => !used.has(f.file_id)).map((f) => row(f.doc_type, { owner_type: f.owner_type, owner_id: f.owner_id }, f, false));
  return [...first, ...rest];
}
