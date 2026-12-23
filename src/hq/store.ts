import Dexie from 'dexie';
import { loadUsername } from '../app/username';
import { randomBytes, toB64 } from '../crypto/b64';
import { db } from '../db/db';
import { loadStatus } from '../team/build-status';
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

/** Your own work, straight from the app in this browser. Null when the app has no providers here. */
export async function loadOwnWork(): Promise<{ name: string; status: StatusPayload } | 'unreadable' | null> {
  try {
    // Asking first matters: opening the app's database would create an empty one.
    if (!(await Dexie.exists(db.name))) return null;
    const [name, status] = await Promise.all([loadUsername(), loadStatus('me')]);
    return status.providers ? { name: name ? `${name} (you)` : 'You', status } : null;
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
