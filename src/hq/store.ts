import Dexie from 'dexie';
import { loadUsername } from '../core/db/username';
import { randomBytes, toB64 } from '../core/crypto/b64';
import { db } from '../core/db/db';
import { isPasscodeSet } from '../core/crypto/keyring';
import { DECLINED, HQ_KEY, HQ_STATUS, loadHqKey, loadOwnSealed } from '../team/own-status';
import { makeInvite, openStatus, type OpenError, type StatusPayload } from '../team/status-file';
import type { Customer } from './customers';
import { hq } from './db';
import { identity, seal, unseal } from './vault';

export interface Member { member_id: string; name: string; added: string; status: StatusPayload | null }

export const loadMembers = async (): Promise<Member[]> => {
  const rows = await hq.members.toArray();
  return (await Promise.all(rows.map((r) => unseal<Member>(r)))).sort((a, b) => a.name.localeCompare(b.name));
};
export const saveMember = async (m: Member): Promise<void> => { await hq.members.put(await seal(m.member_id, m)); };
export const removeMember = async (id: string): Promise<void> => { await hq.members.delete(id); };

/** The id is random and only in the invite, so it also shows that a file comes from someone who was invited. */
export async function addMember(name: string): Promise<Member> {
  const m: Member = { member_id: toB64(randomBytes(16)), name: name.trim(), added: new Date().toISOString(), status: null };
  await saveMember(m);
  return m;
}
export const inviteFor = async (m: Member): Promise<string> => makeInvite({ member_id: m.member_id, name: m.name, hq: (await identity()).publicKey });

export interface FileResult { file: string; ok: boolean; text: string }
const WHY: Record<OpenError, string> = {
  not_status: 'This is not a status file.',
  newer: 'This was made by a newer ProviderKeep. Reload HQ and try again.',
  locked: 'Can’t open it. It is damaged, or was made with an invite code from another HQ.',
};

export async function openStatusFiles(files: File[]): Promise<FileResult[]> {
  const me = await identity();
  const out: FileResult[] = [];
  for (const f of files) {
    const say = (ok: boolean, text: string) => void out.push({ file: f.name, ok, text });
    const r = await openStatus(await f.text(), me);
    if (!r.ok) { say(false, WHY[r.error]); continue; }
    const m = (await loadMembers()).find((x) => x.member_id === r.status.member_id);
    if (!m) { say(false, 'This is from someone who is not on your team list.'); continue; }
    if (m.status && m.status.made_at > r.status.made_at) { say(false, `Skipped. You already have a newer file from ${m.name}.`); continue; }
    await saveMember({ ...m, status: r.status });
    say(true, `Updated ${m.name}.`);
  }
  return out;
}

/** The app in this browser, if someone uses it. Asking first matters: opening its database would create an empty one. */
const appInUse = async (): Promise<boolean> => (await Dexie.exists(db.name)) && (await isPasscodeSet());

/** Leaves HQ's public key for the app, which then asks its user whether to show the work here. */
export async function askApp(): Promise<void> {
  if (!(await appInUse())) return;
  const { publicKey } = await identity();
  await db.transaction('rw', db.meta, async () => {
    if ((await loadHqKey()) === publicKey) return;
    await db.meta.put({ key: HQ_KEY, value: publicKey });
    await db.meta.delete(HQ_STATUS); // it was for another HQ
  });
}

/**
 * Your own work, as the app in this browser last saved it for this HQ. 'waiting' until the app is unlocked and its user
 * says yes. Null when the app is not used here or has no providers.
 */
export async function loadOwnWork(): Promise<{ name: string; status: StatusPayload } | 'waiting' | 'unreadable' | null> {
  try {
    if (!(await appInUse())) return null;
    const [name, sealed, me] = [await loadUsername(), await loadOwnSealed(), await identity()];
    if (sealed === DECLINED) return null;
    const r = sealed ? await openStatus(sealed, me) : null;
    if (!r?.ok) return 'waiting';
    return r.status.providers ? { name: name ? `${name} (you)` : 'You', status: r.status } : null;
  } catch {
    return 'unreadable';
  }
}

export const loadCustomers = async (): Promise<Customer[]> => {
  const rows = await hq.customers.toArray();
  return Promise.all(rows.map((r) => unseal<Customer>(r)));
};
export const saveCustomer = async (c: Customer): Promise<void> => { await hq.customers.put(await seal(c.id, c)); };
export const removeCustomer = async (id: string): Promise<void> => { await hq.customers.delete(id); };
