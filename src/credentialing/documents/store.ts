import { db } from '../../core/db/db';
import { remove, upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import type { DocItem, StoredFile } from '../../core/model/types';

export const MB = 1024 * 1024;
/** One file. Scans are well under this; more would slow down every backup. */
export const MAX_FILE = 20 * MB;

/** `enrollment` is set for a welcome letter only. */
export type FileOwner = Pick<StoredFile, 'owner_type' | 'owner_id' | 'enrollment'>;
export const WELCOME_LETTER = 'Welcome Letter';

/** From the name, not from what the file says it is: only these three are ever shown inside the app. */
export function mimeOf(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
  return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[ext] ?? 'application/octet-stream';
}
/** Can be shown here and put into a packet. */
export const isPage = (f: Pick<StoredFile, 'mime'>): boolean => f.mime !== 'application/octet-stream';

export const sizeText = (n: number): string => (n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / MB).toFixed(1)} MB`);

/** What is wrong with a file someone picked, or '' when it can be kept. */
export function fileProblem(f: { name: string; size: number }): string {
  if (!f.size) return `${f.name} is empty.`;
  if (f.size > MAX_FILE) return `${f.name} is ${sizeText(f.size)}. The limit is ${sizeText(MAX_FILE)}. Save a smaller copy and try again.`;
  return '';
}

/** Keeps a file, encrypted, and ticks its document as on file. Both or neither. A welcome letter is on no checklist, so it ticks nothing. */
export async function attachFile(owner: FileOwner, doc_type: string, file_name: string, bytes: Uint8Array): Promise<StoredFile> {
  const problem = fileProblem({ name: file_name, size: bytes.length });
  if (problem) throw new Error(problem);
  const file: StoredFile = { file_id: newId(), ...owner, doc_type, file_name, mime: mimeOf(file_name), size: bytes.length, added_at: new Date().toISOString() };
  const tick = (docs: DocItem[]): DocItem[] => {
    const cur = docs.find((d) => d.doc_type === doc_type) ?? { doc_type, file_present: false, expires_on: null, verified_at: null };
    return cur.file_present ? docs : [...docs.filter((d) => d !== cur), { ...cur, file_present: true }];
  };
  await db.transaction('rw', [db.doc_files, db.doc_blobs, db.providers, db.locations, db.audit_log], async () => {
    await db.doc_blobs.add({ file_id: file.file_id, bytes });
    await upsert('doc_files', file, 'ui');
    if (owner.enrollment) return;
    if (owner.owner_type === 'provider') {
      const p = await db.providers.get(owner.owner_id);
      if (p) await upsert('providers', { ...p, documents: tick(p.documents) }, 'ui');
    } else {
      const l = await db.locations.get(owner.owner_id);
      if (l) await upsert('locations', { ...l, documents: tick(l.documents) }, 'ui');
    }
  });
  return file;
}

const allFilesOf = async (ownerId: string): Promise<StoredFile[]> =>
  (await db.doc_files.where('owner_id').equals(ownerId).toArray()).sort((a, b) => b.added_at.localeCompare(a.added_at));
/** The owner's documents, newest first. Welcome letters are apart: see lettersOf. */
export const filesOf = async (ownerId: string): Promise<StoredFile[]> => (await allFilesOf(ownerId)).filter((f) => !f.enrollment);
/** Welcome letters from every payer of a provider, newest first. */
export const lettersOf = async (providerId: string): Promise<StoredFile[]> => (await allFilesOf(providerId)).filter((f) => !!f.enrollment);

/** The content, or null when it is not on this computer (a backup restored without its document files). */
export const fileBytes = async (id: string): Promise<Uint8Array | null> => (await db.doc_blobs.get(id))?.bytes ?? null;

/** Takes a file off the list. The Audit Log can bring it back until that entry is pruned. */
export const removeFile = (id: string): Promise<void> => remove('doc_files', id, 'ui');

/** Erases files that are on no list and that no log entry can bring back. */
export async function purgeFiles(): Promise<number> {
  return db.transaction('rw', db.doc_files, db.doc_blobs, db.audit_log, async () => {
    const kept = new Set(await db.doc_files.toCollection().primaryKeys());
    const idle = (await db.doc_blobs.toCollection().primaryKeys()).filter((id) => !kept.has(id));
    if (!idle.length) return 0;
    for (const e of await db.audit_log.toArray()) if (e.entity_type === 'doc_files' && !e.reverted) kept.add(e.entity_id);
    const gone = idle.filter((id) => !kept.has(id));
    await db.doc_blobs.bulkDelete(gone);
    return gone.length;
  });
}

/** Files on the list whose content is not on this computer. */
export async function missingFiles(): Promise<number> {
  const have = new Set(await db.doc_blobs.toCollection().primaryKeys());
  return (await db.doc_files.toCollection().primaryKeys()).filter((id) => !have.has(id)).length;
}
