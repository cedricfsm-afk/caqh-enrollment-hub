import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';

/** A name for the personal touch only. Readable while locked, so it can greet; never a security check. Not in backups. */
const KEY = 'username';
export const MAX_USERNAME = 40;

export const loadUsername = async (): Promise<string> => ((await db.meta.get(KEY))?.value as string | undefined) ?? '';
export const saveUsername = async (name: string): Promise<void> => { await db.meta.put({ key: KEY, value: name.trim().slice(0, MAX_USERNAME) }); };
/** Undefined while loading, '' when none was picked. */
export const useUsername = (): string | undefined => useLiveQuery(loadUsername, []);
