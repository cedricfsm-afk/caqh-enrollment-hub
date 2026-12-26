import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';

/** Raise this when the terms change in a way people should read. Everyone is then asked once more. */
export const TERMS_DATE = '2026-12-26';
const KEY = 'terms';

/** Kept readable while locked: it is saved during setup, before there is a passcode. Not in backups. */
export const acceptTerms = async (): Promise<void> => { await db.meta.put({ key: KEY, value: { date: TERMS_DATE, at: new Date().toISOString() } }); };
export const termsAccepted = async (): Promise<boolean> =>
  ((await db.meta.get(KEY))?.value as { date?: string } | undefined)?.date === TERMS_DATE;
/** Undefined while loading. */
export const useTermsAccepted = (): boolean | undefined => useLiveQuery(termsAccepted, []);
