import { db } from '../db/db';
import { fromB64, randomBytes, toB64 } from '../crypto/b64';
import { IV_BYTES, SALT_BYTES, deriveKey } from '../crypto/kdf';
import { decryptSsn, encryptSsn } from '../crypto/ssn-crypto';
import { isoDate } from '../model/dates';
import type { Assignment, AuditEntry, Enrollment, Location, MetaRow, Payer, PdfTemplate, Provider } from '../model/types';
import { DUP_IGNORED_KEY } from '../readiness/batch';
import { RENEWAL_KEY } from '../expirations/store';

/** App state kept in `meta` that belongs in a backup. The keyring rows never leave the device. */
export const BACKED_UP_META = [RENEWAL_KEY, DUP_IGNORED_KEY];
import { APP_VERSION } from '../version';

export const backupFileName = (d: Date): string => `caqh-roster-backup-${isoDate(d)}.enc.json`;

type BackupProvider = Omit<Provider, 'ssn_encrypted'> & { ssn_plain: string };
type BackupTemplate = Omit<PdfTemplate, 'pdf_bytes'> & { pdf_b64: string };

interface Payload {
  exported_at: string;
  app_version: string;
  providers: BackupProvider[];
  locations: Location[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
  audit_log: AuditEntry[];
  /** Added in Phase 4; older backups lack it. */
  meta?: MetaRow[];
  /** Added in Phase 5; older backups lack it (restore then leaves saved templates alone). */
  pdf_templates?: BackupTemplate[];
}

interface Envelope { version: 1; encrypted: true; salt: string; iv: string; ciphertext: string }

export type RestoreResult =
  | { ok: true; counts: Record<string, number> }
  | { ok: false; error: 'wrong_passphrase' | 'corrupt' | 'unsupported_version' };

/** Full snapshot (everything but the local keyring), encrypted under a backup passphrase. */
export async function exportBackup(passphrase: string): Promise<Blob> {
  const providers: BackupProvider[] = [];
  for (const { ssn_encrypted, ...p } of await db.providers.toArray()) {
    providers.push({ ...p, ssn_plain: ssn_encrypted ? await decryptSsn(ssn_encrypted) : '' });
  }
  const payload: Payload = {
    exported_at: new Date().toISOString(), app_version: APP_VERSION, providers,
    locations: await db.locations.toArray(), assignments: await db.assignments.toArray(),
    enrollments: await db.enrollments.toArray(), payers: await db.payers.toArray(),
    audit_log: await db.audit_log.toArray(),
    meta: (await db.meta.bulkGet(BACKED_UP_META)).filter((r): r is MetaRow => !!r),
    pdf_templates: (await db.pdf_templates.toArray()).map(({ pdf_bytes, ...t }) => ({ ...t, pdf_b64: toB64(pdf_bytes) })),
  };
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  const env: Envelope = { version: 1, encrypted: true, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(ct) };
  return new Blob([JSON.stringify(env)], { type: 'application/json' });
}

const isPayload = (p: unknown): p is Payload =>
  !!p && typeof p === 'object'
  && ['providers', 'locations', 'assignments', 'enrollments', 'payers', 'audit_log']
    .every((k) => Array.isArray((p as Record<string, unknown>)[k]));

/** Replace All. Nothing changes unless decryption and validation both succeed. */
export async function restoreBackup(file: Blob, passphrase: string): Promise<RestoreResult> {
  let env: Envelope;
  try {
    env = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: 'corrupt' };
  }
  if (!env || typeof env !== 'object' || typeof env.ciphertext !== 'string') return { ok: false, error: 'corrupt' };
  if (env.version !== 1) return { ok: false, error: 'unsupported_version' };

  let plain: ArrayBuffer;
  try {
    const key = await deriveKey(passphrase, fromB64(env.salt));
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.ciphertext));
  } catch {
    return { ok: false, error: 'wrong_passphrase' };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return { ok: false, error: 'corrupt' };
  }
  if (!isPayload(payload)) return { ok: false, error: 'corrupt' };

  // Encrypt before the transaction: awaiting Web Crypto inside a Dexie transaction would commit it early.
  const providers: Provider[] = [];
  for (const { ssn_plain, ...p } of payload.providers) {
    providers.push({ ...p, ssn_encrypted: ssn_plain ? await encryptSsn(ssn_plain) : null });
  }

  const meta = (Array.isArray(payload.meta) ? payload.meta : []).filter((r) => BACKED_UP_META.includes(r?.key));
  const templates = Array.isArray(payload.pdf_templates)
    ? payload.pdf_templates.map(({ pdf_b64, ...t }) => ({ ...t, pdf_bytes: fromB64(pdf_b64) }))
    : null;
  const tables = [db.providers, db.locations, db.assignments, db.enrollments, db.payers, db.audit_log];
  try {
    await db.transaction('rw', [...tables, db.meta, db.pdf_templates], async () => {
      if (templates) {
        await db.pdf_templates.clear();
        await db.pdf_templates.bulkAdd(templates);
      }
      await db.meta.bulkDelete(BACKED_UP_META);
      await db.meta.bulkPut(meta);
      await Promise.all(tables.map((t) => t.clear()));
      await db.providers.bulkAdd(providers);
      await db.locations.bulkAdd(payload.locations);
      await db.assignments.bulkAdd(payload.assignments);
      await db.enrollments.bulkAdd(payload.enrollments);
      await db.payers.bulkAdd(payload.payers);
      await db.audit_log.bulkAdd(payload.audit_log);
    });
  } catch {
    return { ok: false, error: 'corrupt' }; // the transaction rolled back: nothing changed
  }
  return {
    ok: true,
    counts: {
      providers: providers.length, locations: payload.locations.length, assignments: payload.assignments.length,
      enrollments: payload.enrollments.length, payers: payload.payers.length, audit_log: payload.audit_log.length,
    },
  };
}
