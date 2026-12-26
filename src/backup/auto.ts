import { LockedError, hasSessionPasscode, keyringId, sessionPasscode } from '../core/crypto/keyring';
import { db } from '../core/db/db';
import { isoDate } from '../core/model/dates';
import { buildPayload, encryptPayload, filesPayload, fingerprint, groupFiles, readBackup, type Payload } from './backup';
import { markBackedUp } from '../core/db/backup-status';

/** Automatic backups: this browser's settings. Not part of a backup; Clear All Data removes them. */
export const AUTO_KEY = 'auto_backup';
const DIR_KEY = 'auto_backup_dir';

export const EVERY_MS = 12 * 3_600_000;
export const KEEP_NEWEST = 14;
export const KEEP_WEEKS = 8;
const RETRY_MS = 15 * 60_000;

type Access = { mode: 'readwrite' };
/** The File System Access parts TypeScript's DOM types may lack. */
export type BackupDir = FileSystemDirectoryHandle & {
  queryPermission(o: Access): Promise<PermissionState>;
  requestPermission(o: Access): Promise<PermissionState>;
};
type PickerWindow = { showDirectoryPicker?: (o: Access & { id: string }) => Promise<BackupDir> };

export type AutoError = 'permission' | 'missing' | 'write';
export interface AutoFile { name: string; at: string }
/** `ids`: the attached files in it. `keyring`: the passcode it opens with. */
export interface AutoPack extends AutoFile { ids: string[]; keyring: string }
export interface AutoState {
  on: boolean;
  folder: string;
  /** Last file written and checked. */
  lastSavedAt: string | null;
  /** Last time the folder was known to hold the current data, saved then or not. */
  lastCheckedAt: string | null;
  fingerprint: string;
  keyring: string;
  /** Files this browser wrote in this folder. Only these are ever cleared. */
  files: AutoFile[];
  /** Document backups in this folder. Each attached file is saved once, not with every backup. */
  packs?: AutoPack[];
  error: AutoError | null;
}
export type AutoResult = 'saved' | 'unchanged' | 'not_due' | 'off' | 'locked' | 'busy' | 'failed';

/** Where the folder handle is kept. An object so tests can swap in a folder that IndexedDB can't copy. */
export const dirStore = {
  get: async (): Promise<BackupDir | undefined> => (await db.meta.get(DIR_KEY))?.value as BackupDir | undefined,
  set: async (dir: BackupDir): Promise<void> => { await db.meta.put({ key: DIR_KEY, value: dir }); },
};

export const loadAuto = async (): Promise<AutoState | null> => ((await db.meta.get(AUTO_KEY))?.value as AutoState | undefined) ?? null;

async function patch(p: Partial<AutoState>): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadAuto();
    if (cur) await db.meta.put({ key: AUTO_KEY, value: { ...cur, ...p } });
  });
}

/** One tab at a time. Without `wait`, a busy lock gives null. */
async function exclusive<T>(wait: boolean, fn: () => Promise<T>): Promise<T | null> {
  if (!navigator.locks) return fn();
  return navigator.locks.request('auto-backup', wait ? {} : { ifAvailable: true }, async (l) => (l ? fn() : null));
}

export const canPickFolder = (): boolean => typeof (window as PickerWindow).showDirectoryPicker === 'function';

/** Opens Chrome's folder window. Null when the user closes it. */
export async function pickFolder(): Promise<BackupDir | null> {
  try {
    return await (window as PickerWindow).showDirectoryPicker!({ id: 'backups', mode: 'readwrite' });
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return null;
    throw e;
  }
}

/** Turns automatic backups on in this folder. The same folder keeps its list of old copies. */
export async function chooseFolder(dir: BackupDir): Promise<void> {
  await exclusive(true, async () => {
    const [cur, old] = [await loadAuto(), await dirStore.get()];
    const same = !!cur && !!old && (await dir.isSameEntry(old).catch(() => false));
    await dirStore.set(dir);
    await db.meta.put({
      key: AUTO_KEY,
      value: same ? { ...cur, on: true, folder: dir.name, error: null }
        : { on: true, folder: dir.name, lastSavedAt: null, lastCheckedAt: null, fingerprint: '', keyring: '', files: [], error: null } satisfies AutoState,
    });
  });
}

export const setAutoOn = (on: boolean): Promise<void> => patch({ on, error: null });

export const nextDue = (s: AutoState): Date | null => (s.lastCheckedAt ? new Date(Date.parse(s.lastCheckedAt) + EVERY_MS) : null);

function isDue(s: AutoState, keyring: string, now: number): boolean {
  if (!s.lastCheckedAt || s.keyring !== keyring) return true;
  const last = Date.parse(s.lastCheckedAt);
  return now - last >= EVERY_MS || last > now; // a clock set back must not stop backups
}

/** Monday of the file's week. Fixed weeks, so a kept file stays kept as it ages. */
function weekOf(at: string): string {
  const d = new Date(at);
  return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)));
}

/** The newest 14, plus the newest of each of the last 8 weeks that have a file. */
export function toKeep(files: AutoFile[]): AutoFile[] {
  const sorted = [...files].sort((a, b) => b.at.localeCompare(a.at));
  const weekly = new Map<string, AutoFile>();
  for (const f of sorted) if (!weekly.has(weekOf(f.at))) weekly.set(weekOf(f.at), f);
  const keep = new Set([...sorted.slice(0, KEEP_NEWEST), ...[...weekly.values()].slice(0, KEEP_WEEKS)]);
  return sorted.filter((f) => keep.has(f));
}

const pad = (n: number) => String(n).padStart(2, '0');
export const autoFileName = (d: Date, n = 1, what = 'auto-backup'): string =>
  `providerkeep-${what}-${isoDate(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${n > 1 ? `-${n}` : ''}.enc.json`;

const nameOf = (e: unknown) => (e as { name?: string } | null)?.name;

/** True when the folder holds the file. Any problem other than "not there" is thrown. */
async function has(dir: BackupDir, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if (nameOf(e) === 'NotFoundError') return false;
    if (nameOf(e) === 'TypeMismatchError') return true; // a folder has that name
    throw e;
  }
}

/** Writes a new file, reads it back and unlocks it. Never overwrites; leaves nothing behind when it fails. */
async function writeChecked(dir: BackupDir, payload: Payload, pass: string, print: string, now: Date, what?: string): Promise<string> {
  const blob = await encryptPayload(payload, pass);
  let n = 1;
  while (await has(dir, autoFileName(now, n, what))) n++;
  const name = autoFileName(now, n, what);
  const handle = await dir.getFileHandle(name, { create: true });
  try {
    const out = await handle.createWritable();
    await out.write(blob);
    await out.close();
    const back = await readBackup(await handle.getFile(), pass);
    if (!back.ok || (await fingerprint(back.payload)) !== print) throw new Error('The saved file did not match.');
  } catch (e) {
    await dir.removeEntry(name).catch(() => undefined);
    throw e;
  }
  return name;
}

/** Clears copies past the limit. A file that won't go stays on the list for next time. */
async function clearOld(dir: BackupDir, files: AutoFile[]): Promise<AutoFile[]> {
  const keep = new Set(toKeep(files));
  const left = new Set(await clearFiles(dir, files.filter((f) => !keep.has(f))));
  return files.filter((f) => keep.has(f) || left.has(f));
}

/** Gives back the files that would not go. */
async function clearFiles<T extends AutoFile>(dir: BackupDir, files: T[]): Promise<T[]> {
  const left: T[] = [];
  for (const f of files) {
    try {
      await dir.removeEntry(f.name);
    } catch (e) {
      if (nameOf(e) !== 'NotFoundError') left.push(f);
    }
  }
  return left;
}

/**
 * Saves attached files that no document backup in the folder holds yet. After a passcode change all are saved again,
 * and only then do the ones with the old passcode go.
 */
async function savePacks(dir: BackupDir, s: AutoState, payload: Payload, pass: string, keyring: string, now: Date): Promise<void> {
  let packs: AutoPack[] = [];
  for (const p of s.packs ?? []) if (await has(dir, p.name)) packs.push(p);
  const saved = new Set(packs.filter((p) => p.keyring === keyring).flatMap((p) => p.ids));
  for (const ids of await groupFiles(payload.doc_files!.filter((f) => !saved.has(f.file_id)))) {
    const part = await filesPayload(ids);
    const name = await writeChecked(dir, part, pass, await fingerprint(part), now, 'documents');
    packs = [...packs, { name, at: now.toISOString(), ids, keyring }];
    await patch({ packs });
  }
  const old = packs.filter((p) => p.keyring !== keyring);
  const left = new Set(await clearFiles(dir, old));
  packs = packs.filter((p) => p.keyring === keyring || left.has(p));
  if (packs.length !== (s.packs ?? []).length || old.length) await patch({ packs });
}

let failedAt = 0;

/**
 * Saves a backup when one is due. `force` (Back Up Now) saves regardless; `early` (before the app locks) saves when
 * anything changed, due or not; `ask` lets Chrome ask for the
 * folder again, which only works right after a click such as Unlock.
 */
export async function runAuto({ force = false, early = false, ask = false }: { force?: boolean; early?: boolean; ask?: boolean } = {}): Promise<AutoResult> {
  const r = await exclusive(force || early || ask, async (): Promise<AutoResult> => {
    const s = await loadAuto();
    if (!s?.on) return 'off';
    if (!hasSessionPasscode()) return 'locked';
    const fail = async (error: AutoError): Promise<AutoResult> => {
      failedAt = Date.now();
      await patch({ error });
      return 'failed';
    };
    try {
      const dir = await dirStore.get();
      if (!dir) return await fail('missing');
      let access = await dir.queryPermission({ mode: 'readwrite' });
      if (access !== 'granted' && ask) access = await dir.requestPermission({ mode: 'readwrite' }).catch(() => access);
      const now = new Date();
      const keyring = await keyringId();
      if (!force && !early && !isDue(s, keyring, now.getTime())) {
        if (access === 'granted' && s.error === 'permission') await patch({ error: null });
        return 'not_due';
      }
      if (access !== 'granted') return s.error === 'permission' ? 'failed' : await fail('permission');
      if (!force && !early && !ask && s.error && Math.abs(now.getTime() - failedAt) < RETRY_MS) return 'failed';

      const pass = sessionPasscode();
      if (!pass) return 'locked';
      const payload = await buildPayload();
      const print = await fingerprint(payload);
      // First the attached files, so a backup never lists one that is not in the folder.
      await savePacks(dir, s, payload, pass, keyring, now);
      const latest = s.files.reduce<AutoFile | null>((a, f) => (!a || f.at > a.at ? f : a), null);
      const at = now.toISOString();
      if (!force && print === s.fingerprint && keyring === s.keyring && latest && (await has(dir, latest.name))) {
        await patch({ lastCheckedAt: at, error: null });
        markBackedUp(now);
        return 'unchanged';
      }
      const name = await writeChecked(dir, payload, pass, print, now);
      const files = [...s.files, { name, at }];
      // Recorded before clearing, so a crash while clearing can't lose track of the new file.
      await patch({ lastSavedAt: at, lastCheckedAt: at, fingerprint: print, keyring, files, error: null });
      markBackedUp(now);
      await patch({ files: await clearOld(dir, files) });
      return 'saved';
    } catch (e) {
      if (e instanceof LockedError) return 'locked';
      return fail(nameOf(e) === 'NotAllowedError' ? 'permission' : nameOf(e) === 'NotFoundError' ? 'missing' : 'write');
    }
  });
  return r ?? 'busy';
}
