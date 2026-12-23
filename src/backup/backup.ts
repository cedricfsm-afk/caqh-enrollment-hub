import { db } from '../db/db';
import { keyOf } from '../db/repo';
import { lock, recoveryCode, unwrapWith, wrapWith, type WrappedKey } from '../crypto/keyring';
import { normalizeCode } from '../crypto/recovery-code';
import { clearBackupStatus } from './status';
import { APP_VERSION } from '../version';
import { fromB64, randomBytes, toB64 } from '../crypto/b64';
import { IV_BYTES, SALT_BYTES, deriveKey } from '../crypto/kdf';
import { openSecret, openWho } from '../logins/store';
import type { ProviderLogin } from '../logins/types';
import { decryptSsn, encryptSsn } from '../crypto/ssn-crypto';
import { isoDate } from '../model/dates';
import type { Assignment, AuditEntry, Enrollment, Location, MetaRow, OwnershipInterest, Payer, PdfTemplate, Provider, SheetTemplate } from '../model/types';
import { CHECKLISTS_KEY } from '../checklists/store';
import { REVAL_META } from '../checks/revalidation';
import { DUP_IGNORED_KEY } from '../readiness/batch';
import { RENEWAL_KEY } from '../expirations/store';

/** App state kept in `meta` that belongs in a backup. The keyring rows never leave the device. */
export const BACKED_UP_META = [RENEWAL_KEY, DUP_IGNORED_KEY, CHECKLISTS_KEY, REVAL_META];

export const backupFileName = (d: Date): string => `caqh-roster-backup-${isoDate(d)}.enc.json`;

type BackupProvider = Omit<Provider, 'ssn_encrypted'> & { ssn_plain: string };
/** Owner SSNs travel as plain digits inside the encrypted file (the device key does not leave the device). */
type BackupOwner = Omit<OwnershipInterest, 'ssn_encrypted'> & { ssn_plain: string };
type BackupLocation = Omit<Location, 'ownership_interests'> & { ownership_interests?: BackupOwner[] };
/** Logins travel readable inside the encrypted file, like SSNs. The two values are the JSON that is encrypted on the device. */
type BackupLogin = Omit<ProviderLogin, 'who_encrypted' | 'secret_encrypted'> & { who_plain: string; secret_plain: string };
type BackupTemplate = Omit<PdfTemplate, 'pdf_bytes'> & { pdf_b64: string };
type BackupSheetTemplate = Omit<SheetTemplate, 'file_bytes'> & { file_b64: string };

export interface Payload {
  exported_at: string;
  app_version: string;
  providers: BackupProvider[];
  locations: BackupLocation[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
  audit_log: AuditEntry[];
  /** Added in Phase 4; older backups lack it. */
  meta?: MetaRow[];
  /** Added in Phase 5; older backups lack it (restore then leaves saved templates alone). */
  pdf_templates?: BackupTemplate[];
  /** Excel/CSV roster templates; older backups lack it (restore then leaves them alone). */
  sheet_templates?: BackupSheetTemplate[];
  /** Provider logins; older backups lack it (restore then leaves them alone). */
  logins?: BackupLogin[];
}

interface Envelope {
  version: 1; encrypted: true; salt: string; iv: string; ciphertext: string;
  /** The file's key again, locked by the recovery code. Missing in older files and when no code was made. */
  recovery?: WrappedKey;
}

/** Full snapshot: everything but the local keyring. Holds plain SSNs and passwords, so it must only leave memory encrypted. */
export async function buildPayload(): Promise<Payload> {
  const providers: BackupProvider[] = [];
  for (const { ssn_encrypted, ...p } of await db.providers.toArray()) {
    providers.push({ ...p, ssn_plain: ssn_encrypted ? await decryptSsn(ssn_encrypted) : '' });
  }
  const locations: BackupLocation[] = [];
  for (const l of await db.locations.toArray()) {
    const { ownership_interests, ...rest } = l;
    if (!ownership_interests) { locations.push(rest); continue; }
    const owners: BackupOwner[] = [];
    for (const { ssn_encrypted, ...o } of ownership_interests) owners.push({ ...o, ssn_plain: ssn_encrypted ? await decryptSsn(ssn_encrypted) : '' });
    locations.push({ ...rest, ownership_interests: owners });
  }
  const logins: BackupLogin[] = [];
  for (const l of await db.logins.toArray()) {
    const { who_encrypted, secret_encrypted, ...rest } = l;
    const who = who_encrypted && await openWho(l);
    const secret = secret_encrypted && await openSecret(l);
    logins.push({ ...rest, who_plain: who ? JSON.stringify(who) : '', secret_plain: secret ? JSON.stringify(secret) : '' });
  }
  return {
    exported_at: new Date().toISOString(), app_version: APP_VERSION, providers,
    locations, assignments: await db.assignments.toArray(),
    enrollments: await db.enrollments.toArray(), payers: await db.payers.toArray(),
    audit_log: await db.audit_log.toArray(),
    meta: (await db.meta.bulkGet(BACKED_UP_META)).filter((r): r is MetaRow => !!r),
    pdf_templates: (await db.pdf_templates.toArray()).map(({ pdf_bytes, ...t }) => ({ ...t, pdf_b64: toB64(pdf_bytes) })),
    sheet_templates: (await db.sheet_templates.toArray()).map(({ file_bytes, ...t }) => ({ ...t, file_b64: toB64(file_bytes) })),
    logins,
  };
}

/** Same data → same fingerprint, whenever and by whichever app version it is taken. */
export async function fingerprint({ exported_at: _at, app_version: _v, ...data }: Payload): Promise<string> {
  return toB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data))));
}

export async function encryptPayload(payload: Payload, passphrase: string): Promise<Blob> {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const code = await recoveryCode();
  const key = await deriveKey(passphrase, salt, code !== null);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  const env: Envelope = { version: 1, encrypted: true, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(ct), ...(code ? { recovery: await wrapWith(key, code) } : {}) };
  return new Blob([JSON.stringify(env)], { type: 'application/json' });
}

/** Full snapshot, encrypted under a backup passphrase (and the recovery code, when there is one). */
export const exportBackup = async (passphrase: string): Promise<Blob> => encryptPayload(await buildPayload(), passphrase);

const isPayload = (p: unknown): p is Payload =>
  !!p && typeof p === 'object'
  && ['providers', 'locations', 'assignments', 'enrollments', 'payers', 'audit_log']
    .every((k) => Array.isArray((p as Record<string, unknown>)[k]));

export type RestoreMode = 'replace' | 'merge';
export type BackupError = 'wrong_passphrase' | 'corrupt' | 'unsupported_version';
export type BackupKind = 'encrypted' | 'plain' | 'corrupt';
export const BACKUP_TABLES = ['providers', 'locations', 'assignments', 'enrollments', 'payers', 'audit_log', 'pdf_templates', 'sheet_templates', 'logins'] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];
export interface RestorePreview {
  /** Rows in the file, per table. */
  incoming: Record<BackupTable, number>;
  /** Rows in the file whose id already exists here (Merge skips these). */
  existing: Record<BackupTable, number>;
  /** Rows in this browser now. */
  current: Record<BackupTable, number>;
  exported_at: string;
  app_version: string;
}

export type RestoreResult =
  | { ok: true; counts: Record<string, number> }
  | { ok: false; error: BackupError };

async function parseFile(file: Blob): Promise<unknown> {
  try {
    return JSON.parse(await file.text());
  } catch {
    return undefined;
  }
}

/** Encrypted envelope, plain (unencrypted) payload JSON, or neither. Decides whether to ask for a passphrase. */
export async function detectBackup(file: Blob): Promise<BackupKind> {
  const j = await parseFile(file);
  if (isPayload(j)) return 'plain';
  if (j && typeof j === 'object' && (j as Envelope).encrypted === true && typeof (j as Envelope).ciphertext === 'string') return 'encrypted';
  return 'corrupt';
}

export type ReadResult = { ok: true; payload: Payload; encrypted: boolean } | { ok: false; error: BackupError };

/** Decrypts (when needed) and validates. Changes nothing. */
export async function readBackup(file: Blob, passphrase = ''): Promise<ReadResult> {
  const j = await parseFile(file);
  if (isPayload(j)) return { ok: true, payload: j, encrypted: false };
  const env = j as Envelope;
  if (!env || typeof env !== 'object' || typeof env.ciphertext !== 'string') return { ok: false, error: 'corrupt' };
  if (env.version !== 1) return { ok: false, error: 'unsupported_version' };

  const open = async (key: CryptoKey | null) => {
    if (!key) return null;
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.ciphertext)).catch(() => null);
  };
  let plain: ArrayBuffer | null = null;
  try {
    plain = await open(await deriveKey(passphrase, fromB64(env.salt)))
      ?? await open(await unwrapWith(env.recovery, normalizeCode(passphrase)));
  } catch { /* unreadable parts: same answer as a wrong passphrase */ }
  if (!plain) return { ok: false, error: 'wrong_passphrase' };
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return { ok: false, error: 'corrupt' };
  }
  if (!isPayload(payload)) return { ok: false, error: 'corrupt' };
  return { ok: true, payload, encrypted: true };
}

const rowsOf = (p: Payload): Record<BackupTable, Array<Record<string, unknown>>> => ({
  providers: p.providers, locations: p.locations, assignments: p.assignments, enrollments: p.enrollments,
  payers: p.payers, audit_log: p.audit_log, pdf_templates: p.pdf_templates ?? [],
  sheet_templates: p.sheet_templates ?? [], logins: p.logins ?? [],
} as unknown as Record<BackupTable, Array<Record<string, unknown>>>);

function rowKey(t: BackupTable, r: Record<string, unknown>): string | string[] {
  if (t === 'audit_log') return r.log_id as string;
  if (t === 'pdf_templates' || t === 'sheet_templates') return r.template_id as string;
  return keyOf(t, r) as string | string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tbl = (t: BackupTable) => db.table(t) as any;
async function existingCount(t: BackupTable, rows: Array<Record<string, unknown>>): Promise<number> {
  if (!rows.length) return 0;
  const found = (await tbl(t).bulkGet(rows.map((r) => rowKey(t, r)))) as unknown[];
  return found.filter(Boolean).length;
}

/** Counts for the Restore Preview modal. */
export async function previewRestore(p: Payload): Promise<RestorePreview> {
  const rows = rowsOf(p);
  const incoming = {} as Record<BackupTable, number>;
  const existing = {} as Record<BackupTable, number>;
  const current = {} as Record<BackupTable, number>;
  for (const t of BACKUP_TABLES) {
    incoming[t] = rows[t].length;
    existing[t] = await existingCount(t, rows[t]);
    current[t] = await tbl(t).count();
  }
  return { incoming, existing, current, exported_at: p.exported_at ?? '', app_version: p.app_version ?? '' };
}

/**
 * Replace All: wipes the backed-up tables and loads the file.
 * Merge / Skip Existing IDs: adds only rows whose id is not here yet; nothing here is overwritten.
 * Either way it is one transaction: nothing changes unless all of it succeeds.
 */
export async function applyRestore(payload: Payload, mode: RestoreMode): Promise<RestoreResult> {
  // Encrypt before the transaction: awaiting Web Crypto inside a Dexie transaction would commit it early.
  const providers: Provider[] = [];
  for (const { ssn_plain, ...p } of payload.providers) {
    providers.push({ ...p, ssn_encrypted: ssn_plain ? await encryptSsn(ssn_plain) : null });
  }
  const locations: Location[] = [];
  for (const l of payload.locations) {
    if (!Array.isArray(l.ownership_interests)) { locations.push(l as Location); continue; }
    const owners: OwnershipInterest[] = [];
    for (const o of l.ownership_interests) {
      const { ssn_plain, ...rest } = o as BackupOwner & { ssn_encrypted?: unknown };
      delete rest.ssn_encrypted;
      owners.push({ ...rest, ssn_encrypted: ssn_plain ? await encryptSsn(ssn_plain) : null, ssn_last4: ssn_plain ? ssn_plain.slice(-4) : rest.ssn_last4 ?? '' });
    }
    locations.push({ ...l, ownership_interests: owners });
  }
  const meta = (Array.isArray(payload.meta) ? payload.meta : []).filter((r) => BACKED_UP_META.includes(r?.key));
  const templates = Array.isArray(payload.pdf_templates)
    ? payload.pdf_templates.map(({ pdf_b64, ...t }) => ({ ...t, pdf_bytes: fromB64(pdf_b64) }))
    : null;
  const sheets = Array.isArray(payload.sheet_templates)
    ? payload.sheet_templates.map(({ file_b64, ...t }) => ({ ...t, file_bytes: fromB64(file_b64) }))
    : null;
  const logins: ProviderLogin[] | null = Array.isArray(payload.logins) ? [] : null;
  for (const { who_plain, secret_plain, ...l } of payload.logins ?? []) {
    logins!.push({ ...l, who_encrypted: who_plain ? await encryptSsn(who_plain) : null, secret_encrypted: secret_plain ? await encryptSsn(secret_plain) : null,
      ...(secret_plain ? {} : { has_password: false, has_notes: false, password_set_on: '' }) });
  }
  const incoming: Record<BackupTable, Array<Record<string, unknown>>> = {
    ...rowsOf(payload), providers, locations, pdf_templates: templates ?? [], sheet_templates: sheets ?? [], logins: logins ?? [],
  } as unknown as Record<BackupTable, Array<Record<string, unknown>>>;
  const counts: Record<string, number> = {};
  try {
    await db.transaction('rw', [...BACKUP_TABLES.map(tbl), db.meta], async () => {
      if (mode === 'replace') {
        for (const t of BACKUP_TABLES) {
          if (t === 'pdf_templates' && !templates) { counts[t] = 0; continue; } // older backup: leave saved templates alone
          if (t === 'sheet_templates' && !sheets) { counts[t] = 0; continue; }
          if (t === 'logins' && !logins) { counts[t] = 0; continue; }
          await tbl(t).clear();
          await tbl(t).bulkAdd(incoming[t]);
          counts[t] = incoming[t].length;
        }
        await db.meta.bulkDelete(BACKED_UP_META);
        await db.meta.bulkPut(meta);
      } else {
        for (const t of BACKUP_TABLES) {
          const rows = incoming[t];
          const found = rows.length ? ((await tbl(t).bulkGet(rows.map((r) => rowKey(t, r)))) as unknown[]) : [];
          const fresh = rows.filter((_, i) => !found[i]);
          if (fresh.length) await tbl(t).bulkAdd(fresh);
          counts[t] = fresh.length;
        }
        const have = new Set((await db.meta.bulkGet(BACKED_UP_META)).filter(Boolean).map((r) => r!.key));
        await db.meta.bulkPut(meta.filter((r) => !have.has(r.key)));
      }
    });
  } catch {
    return { ok: false, error: 'corrupt' }; // the transaction rolled back: nothing changed
  }
  return { ok: true, counts };
}

/** Replace All in one call (kept for callers and tests from earlier phases). */
export async function restoreBackup(file: Blob, passphrase: string, mode: RestoreMode = 'replace'): Promise<RestoreResult> {
  const r = await readBackup(file, passphrase);
  return r.ok ? applyRestore(r.payload, mode) : r;
}

/**
 * Clear All Data: deletes the whole IndexedDB database (every store, audit_log and PDF templates
 * included, and the passcode keyring) plus the backup-reminder state. The caller reloads the page;
 * the app then asks for a new passcode and re-seeds the 14 payers.
 */
export async function clearAllData(): Promise<void> {
  lock();
  clearBackupStatus();
  await db.delete();
}
