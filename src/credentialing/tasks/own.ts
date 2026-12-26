import { db } from '../../core/db/db';
import { countEdit } from '../../core/db/backup-status';

/** Tasks the user typed in. Kept in `meta`, encrypted there like every record. */
export const OWN_TASKS_KEY = 'own_tasks';
export interface OwnTask {
  id: string;
  text: string;
  due: string; // YYYY-MM-DD, '' = now
  provider_id?: string;
}

export const loadOwnTasks = async (): Promise<OwnTask[]> => ((await db.meta.get(OWN_TASKS_KEY))?.value as OwnTask[] | undefined) ?? [];

async function patch(fn: (l: OwnTask[]) => OwnTask[]): Promise<void> {
  await db.transaction('rw', db.meta, async () => { await db.meta.put({ key: OWN_TASKS_KEY, value: fn(await loadOwnTasks()) }); });
  countEdit();
}
/** Adds the task, or replaces the one with the same id. */
export const saveOwnTask = (t: OwnTask) => patch((l) => (l.some((x) => x.id === t.id) ? l.map((x) => (x.id === t.id ? t : x)) : [...l, t]));
export const removeOwnTask = (id: string) => patch((l) => l.filter((x) => x.id !== id));
