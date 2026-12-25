import { db } from '../core/db/db';

/** Asks Chrome not to evict our IndexedDB; remembers the answer for Settings. */
export async function requestPersistence(): Promise<boolean> {
  let persisted = false;
  try {
    persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false;
  } catch {
    persisted = false;
  }
  await db.meta.put({ key: 'persisted', value: persisted });
  return persisted;
}
