import { fromB64, randomBytes, toB64 } from '../core/crypto/b64';
import { IV_BYTES } from '../core/crypto/kdf';
import { TASK_TYPES, type Task } from '../credentialing/tasks/items';

/** One thing to do, as HQ sees it. Names and dates only: never an ID number. */
export type StatusTask = Pick<Task, 'type' | 'due' | 'when' | 'who' | 'what' | 'where' | 'why' | 'waiting'>;
export interface StatusPayload {
  v: 1;
  member_id: string;
  /** Timestamp: the newest file wins. */
  made_at: string;
  /** Sender's calendar day, YYYY-MM-DD. Day counts in the file are as of this day. */
  as_of: string;
  providers: number;
  /** Requests a payer has now. */
  with_payer: number;
  tasks: StatusTask[];
  /** Documents payers need that are not on file, one row per provider or group. */
  missing: { who: string; docs: string[] }[];
}

/** HQ's key pair. The private half never leaves HQ's encrypted database. */
export interface Identity { publicKey: string; privateKey: JsonWebKey }
export interface Invite { member_id: string; name: string; hq: string }

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const PREFIX = 'PKHQ1.';
const FORMAT = 'providerkeep-status';

export async function newIdentity(): Promise<Identity> {
  const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  return { publicKey: toB64(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

const importPublic = (b64: string) => crypto.subtle.importKey('raw', fromB64(b64), CURVE, false, []);

export const makeInvite = (i: Invite): string => PREFIX + toB64(new TextEncoder().encode(JSON.stringify(i)));

/** Null when the code is cut off, changed, or something else. Line breaks added by email are fine. */
export async function readInvite(code: string): Promise<Invite | null> {
  const clean = code.replace(/\s+/g, '');
  if (!clean.startsWith(PREFIX)) return null;
  try {
    const i = JSON.parse(new TextDecoder().decode(fromB64(clean.slice(PREFIX.length)))) as Partial<Invite> | null;
    if (typeof i?.member_id !== 'string' || !i.member_id || typeof i.name !== 'string' || typeof i.hq !== 'string') return null;
    await importPublic(i.hq); // throws when it is not a real key
    return { member_id: i.member_id, name: i.name, hq: i.hq };
  } catch {
    return null;
  }
}

/** Both keys go into the file key, so a file locked for one HQ can't be passed off as made for another. */
async function fileKey(priv: CryptoKey, pub: CryptoKey, oneTime: string, hq: string, use: KeyUsage): Promise<CryptoKey> {
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(`${FORMAT}|1|${oneTime}|${hq}`) },
    base, { name: 'AES-GCM', length: 256 }, false, [use],
  );
}

/** Locks a status so that only the HQ that made the invite can open it. The sender can't open it again either. */
export async function sealStatus(status: StatusPayload, hq: string): Promise<string> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  const key = toB64(await crypto.subtle.exportKey('raw', pair.publicKey));
  const iv = randomBytes(IV_BYTES);
  const aes = await fileKey(pair.privateKey, await importPublic(hq), key, hq, 'encrypt');
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(status)));
  return JSON.stringify({ format: FORMAT, v: 1, key, iv: toB64(iv), ct: toB64(ct) });
}

export type OpenError = 'not_status' | 'newer' | 'locked';
export type OpenResult = { ok: true; status: StatusPayload } | { ok: false; error: OpenError };

export async function openStatus(text: string, identity: Identity): Promise<OpenResult> {
  let f: { format?: unknown; v?: unknown; key: string; iv: string; ct: string };
  try {
    f = JSON.parse(text);
  } catch {
    return { ok: false, error: 'not_status' };
  }
  if (f?.format !== FORMAT) return { ok: false, error: 'not_status' };
  if (f.v !== 1) return { ok: false, error: 'newer' };
  try {
    const priv = await crypto.subtle.importKey('jwk', identity.privateKey, CURVE, false, ['deriveBits']);
    const aes = await fileKey(priv, await importPublic(f.key), f.key, identity.publicKey, 'decrypt');
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(f.iv) }, aes, fromB64(f.ct));
    const status = clean(JSON.parse(new TextDecoder().decode(raw)));
    return status ? { ok: true, status } : { ok: false, error: 'not_status' };
  } catch {
    return { ok: false, error: 'locked' };
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const day = (v: unknown): string => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Keeps only the known fields, in the right types, so an odd file can't break the screen. */
function clean(p: Record<string, unknown> | null): StatusPayload | null {
  if (!p || !str(p.member_id) || !day(p.as_of) || Number.isNaN(Date.parse(str(p.made_at)))) return null;
  return {
    v: 1, member_id: str(p.member_id), made_at: new Date(str(p.made_at)).toISOString(), as_of: day(p.as_of), providers: count(p.providers), with_payer: count(p.with_payer),
    tasks: rows(p.tasks).filter((t) => (TASK_TYPES as readonly unknown[]).includes(t.type)).map((t) => ({
      type: t.type as StatusTask['type'], due: day(t.due), when: t.when === 'soon' ? 'soon' : 'now', who: str(t.who), what: str(t.what), where: str(t.where), why: str(t.why),
      waiting: t.waiting === null || t.waiting === undefined ? null : count(t.waiting),
    })),
    missing: rows(p.missing).map((m) => ({ who: str(m.who), docs: Array.isArray(m.docs) ? m.docs.map(str).filter(Boolean) : [] })),
  };
}
