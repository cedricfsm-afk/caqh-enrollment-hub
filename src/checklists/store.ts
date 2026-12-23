import { db } from '../db/db';
import { cleanState } from '../model/credentials';
import type { Provider } from '../model/types';
import { PROVIDER_TYPES } from './catalog';
import type { ChecklistItem, ProviderType } from './types';

/** Edited lists live in `meta`: type id → items. Types not in it use the app's own list. */
export const CHECKLISTS_KEY = 'checklists';
export type ChecklistEdits = Record<string, ChecklistItem[]>;

export const loadChecklistEdits = async (): Promise<ChecklistEdits> =>
  ((await db.meta.get(CHECKLISTS_KEY))?.value as ChecklistEdits | undefined) ?? {};

/** Saves one type's list, or with null goes back to the app's own. */
export async function saveChecklist(typeId: string, items: ChecklistItem[] | null): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadChecklistEdits();
    if (items) cur[typeId] = items; else delete cur[typeId];
    await db.meta.put({ key: CHECKLISTS_KEY, value: cur });
  });
}

export const typesWith = (edits: ChecklistEdits): ProviderType[] => PROVIDER_TYPES.map((t) => (edits[t.id] ? { ...t, items: edits[t.id] } : t));

/** The provider's list, or null until someone sets the provider type. */
export const checklistOf = (p: Pick<Provider, 'provider_type'>, edits: ChecklistEdits): ProviderType | null =>
  typesWith(edits).find((t) => t.id === p.provider_type) ?? null;

export const appliesIn = (i: ChecklistItem, state: string): boolean =>
  !i.states?.length || !cleanState(state) || i.states.includes(cleanState(state));

/** Documents this provider must have on file to practice at a location in `state`. */
export const requiredDocs = (p: Pick<Provider, 'provider_type'>, state: string, edits: ChecklistEdits): string[] =>
  (checklistOf(p, edits)?.items ?? []).filter((i) => i.need === 'required' && appliesIn(i, state)).map((i) => i.doc);
