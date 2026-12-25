import { db } from '../core/db/db';
import type { StatusPayload } from './status-file';

/**
 * How Admin HQ gets the work done in this browser, now that it can't read the app's encrypted records:
 * HQ leaves its public key (HQ_KEY), the user says yes once in the app, and the app then keeps a status here
 * that only that HQ can open (HQ_STATUS). Same content as the file a teammate sends. Both rows are readable while locked.
 */
export const HQ_KEY = 'hq_key';
export const HQ_STATUS = 'hq_status';
/** The user's answer, encrypted like everything else. It counts for one HQ only: a new HQ has to ask again. */
const HQ_SHARE = 'hq_share';
/** In place of a status after a No, so HQ stops asking. */
export const DECLINED = 'declined';
export interface HqShare { hq: string; allow: boolean }

const read = async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined;
export const loadHqKey = () => read<string>(HQ_KEY);
export const loadOwnSealed = () => read<string>(HQ_STATUS);

/** Null when no HQ in this browser has asked. */
export async function loadShare(): Promise<{ hq: string; answer: 'yes' | 'no' | 'ask' } | null> {
  const hq = await loadHqKey();
  if (!hq) return null;
  const share = await read<HqShare>(HQ_SHARE);
  return { hq, answer: share?.hq !== hq ? 'ask' : share.allow ? 'yes' : 'no' };
}

export async function answerShare(hq: string, allow: boolean): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: HQ_SHARE, value: { hq, allow } satisfies HqShare });
    if (!allow) await db.meta.put({ key: HQ_STATUS, value: DECLINED });
  });
}

/** Saves a sealed status, unless the user said no or HQ changed while it was being made. */
export async function putOwnSealed(hq: string, sealed: string): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const now = await loadShare();
    if (now?.hq === hq && now.answer === 'yes') await db.meta.put({ key: HQ_STATUS, value: sealed });
  });
}

/** What HQ would show, apart from when it was made. */
export const sameWork = (a: StatusPayload, b: StatusPayload): boolean => JSON.stringify({ ...a, made_at: '' }) === JSON.stringify({ ...b, made_at: '' });
