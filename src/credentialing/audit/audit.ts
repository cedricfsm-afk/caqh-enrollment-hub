import { db } from '../../core/db/db';
import { BATCH_ENTITY, DELETE_LOCATION_SOURCE, DELETE_PROVIDER_SOURCE, ENTITY_TABLES, logAction, logBatch, parseKey, remove, upsert, type EntityTable } from '../../core/db/repo';
import { purgeFiles } from '../documents/store';
import { toCsv } from '../../files/format';
import { LOGIN_SECRET_FIELDS } from '../../core/model/login';
import { newId } from '../../core/model/id';
import { maskSsn } from '../../core/model/ssn';
import type { Assignment, AuditAction, AuditEntry, EncryptedValue } from '../../core/model/types';
import { decryptSsn } from '../../core/crypto/ssn-crypto';
import { loadReadinessIndex } from '../readiness/batch';
import type { ReadinessStatus } from '../readiness/types';

export const AUDIT_WARN_AT = 1000;
export const PRUNE_DAYS = 90;
const DAY_MS = 86_400_000;

const REVERTIBLE: ReadonlySet<AuditAction> = new Set(['CREATE', 'UPDATE', 'DELETE', 'PDF_IMPORT_OVERWRITE', 'MERGE']);
const isEntityTable = (t: string): t is EntityTable => (ENTITY_TABLES as string[]).includes(t);

/** The one entry that stands for a whole bulk import. */
export const isBatchImport = (e: AuditEntry): boolean => e.entity_type === BATCH_ENTITY && ['BULK_ENROLLMENT_IMPORT', 'BULK_PAYER_IMPORT', 'BULK_PROVIDER_IMPORT', 'BULK_LOCATION_IMPORT'].includes(e.action_type);
/** An entry that belongs to a batch, listed under the batch's own entry. */
export const isBatchPart = (e: AuditEntry): boolean => !!e.batch_id && e.entity_type !== BATCH_ENTITY;

/** Why an entry can't be reverted, or null when it can. */
export function revertBlocker(e: AuditEntry): string | null {
  if (e.reverted) return 'Already reverted.';
  if (isBatchImport(e)) return null;
  if (!REVERTIBLE.has(e.action_type) || !isEntityTable(e.entity_type)) return 'This kind of entry has nothing to restore.';
  if (e.action_type !== 'CREATE' && !e.snapshot_before) return 'No snapshot was saved for this entry.';
  return null;
}

/** Later, still-live entries for the same record. Reverting restores the old snapshot over them too. */
export const laterChanges = (e: AuditEntry, all: AuditEntry[]): number =>
  all.filter((x) => x.entity_type === e.entity_type && x.entity_id === e.entity_id && x.timestamp > e.timestamp && !x.reverted).length;

export type RevertResult =
  | { ok: true; changed: boolean; ssnKept: boolean; loginKept: boolean; readiness: ReadinessStatus | null }
  | { ok: false; error: string };

/**
 * One-click revert: restores `snapshot_before` (or deletes a CREATEd record), logs REVERT,
 * marks the entry reverted, then re-runs the readiness engine for the affected provider.
 * Audit snapshots never hold the SSN, so a provider keeps the SSN it has now.
 */
export async function revertEntry(logId: string): Promise<RevertResult> {
  const entry = await db.audit_log.get(logId);
  if (!entry) return { ok: false, error: 'Entry not found.' };
  if (isBatchImport(entry)) return { ok: false, error: 'Undo the whole import instead.' };
  const blocked = revertBlocker(entry);
  if (blocked) return { ok: false, error: blocked };
  const t = entry.entity_type as EntityTable;
  const key = parseKey(t, entry.entity_id);
  let changed = false;
  let ssnKept = false;
  let loginKept = false;
  // Undoing a provider hard delete also brings back its assignments, enrollments, logins and files.
  // Undoing a facility delete brings back its assignments, enrollments and files.
  const ownFile = (x: AuditEntry) => x.entity_type === 'doc_files' && (x.snapshot_before as { owner_id?: string } | null)?.owner_id === entry.entity_id;
  const wholeLocation = t === 'locations' && entry.action_type === 'DELETE' && entry.source === DELETE_LOCATION_SOURCE;
  const cascade = t === 'providers' && entry.action_type === 'DELETE' && entry.source === DELETE_PROVIDER_SOURCE
    ? (await db.audit_log.where('timestamp').belowOrEqual(entry.timestamp).toArray()).filter((x) => !x.reverted
      && x.action_type === 'DELETE' && x.source === DELETE_PROVIDER_SOURCE && (ownFile(x) || (x.entity_type === 'logins' ? (x.snapshot_before as { provider_id?: string } | null)?.provider_id === entry.entity_id
        : (x.entity_type === 'assignments' || x.entity_type === 'enrollments') && x.entity_id.startsWith(`${entry.entity_id}|`))))
    : wholeLocation
      ? (await db.audit_log.where('timestamp').belowOrEqual(entry.timestamp).toArray()).filter((x) => !x.reverted
        && x.action_type === 'DELETE' && x.source === DELETE_LOCATION_SOURCE && (ownFile(x) || ((x.entity_type === 'assignments' || x.entity_type === 'enrollments')
        && x.entity_id.split('|')[1] === entry.entity_id)))
      : [];
  // The kept ciphertext only opens with this device's key (a snapshot from a restored backup may not): check before the transaction.
  const snapEnc = (entry.snapshot_before as Record<string, unknown> | null)?.ssn_encrypted as EncryptedValue | undefined;
  let snapSsnOk = false;
  if (t === 'providers' && entry.action_type === 'DELETE' && snapEnc) {
    try { await decryptSsn(snapEnc); snapSsnOk = true; } catch { snapSsnOk = false; }
  }
  await db.transaction('rw', [...new Set([db.table(t), db.providers, db.locations, db.assignments, db.enrollments, db.logins, db.doc_files, db.audit_log])], async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const current = (await (db.table(t) as any).get(key)) as Record<string, unknown> | undefined;
    const before = await db.audit_log.count();
    if (entry.action_type === 'CREATE') {
      if (current) await remove(t, key, 'revert', 'REVERT');
    } else {
      const snap = { ...(entry.snapshot_before as Record<string, unknown>) };
      // A hard-delete snapshot keeps the SSN ciphertext; other snapshots never hold it, so the current SSN stays.
      if (t === 'providers' && !(entry.action_type === 'DELETE' && !current && snapSsnOk)) {
        snap.ssn_encrypted = current?.ssn_encrypted ?? null;
        snap.ssn_last4 = current?.ssn_last4 ?? '';
        ssnKept = !!current && current.ssn_last4 !== (entry.snapshot_before as Record<string, unknown>).ssn_last4;
      }
      // Same for a login: the log has no username or password to put back, so the current ones stay.
      if (t === 'logins' && entry.action_type !== 'DELETE') {
        const blank = { who_encrypted: null, secret_encrypted: null, has_password: false, has_notes: false, password_set_on: '' };
        for (const f of LOGIN_SECRET_FIELDS) snap[f] = current ? current[f] : blank[f];
        loginKept = entry.changes.some((c) => c.field === 'username or code contact' || c.field === 'password or notes');
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await upsert(t, snap as any, 'revert', 'REVERT');
    }
    for (const c of cascade) {
      const ct = c.entity_type as EntityTable;
      // The delete made another location primary. Only one can be.
      if (wholeLocation && ct === 'assignments' && (c.snapshot_before as Assignment).is_primary_location) {
        for (const a of await db.assignments.where('provider_id').equals(c.entity_id.split('|')[0]).toArray()) {
          if (a.is_primary_location && a.location_id !== entry.entity_id) await upsert('assignments', { ...a, is_primary_location: false }, 'revert', 'REVERT');
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (!(await (db.table(ct) as any).get(parseKey(ct, c.entity_id)))) await upsert(ct, c.snapshot_before as any, 'revert', 'REVERT');
      await db.audit_log.update(c.log_id, { reverted: true });
    }
    changed = (await db.audit_log.count()) > before;
    await db.audit_log.update(logId, { reverted: true });
  });
  const pid = t === 'providers' ? entry.entity_id : t === 'assignments' || t === 'enrollments' ? entry.entity_id.split('|')[0] : null;
  const readiness = pid ? (await loadReadinessIndex()).byProvider.get(pid) ?? null : null;
  return { ok: true, changed, ssnKept, loginKept, readiness };
}

const recordKey = (e: AuditEntry) => `${e.entity_type}:${e.entity_id}`;

/** How many records a bulk import wrote were changed again afterwards. Undoing the import undoes those changes too. */
export function changedSinceBatch(batchId: string, all: AuditEntry[]): number {
  const parts = new Map(all.filter((e) => e.batch_id === batchId && isBatchPart(e) && !e.reverted).map((e) => [recordKey(e), e.timestamp]));
  const later = all.filter((e) => e.batch_id !== batchId && !e.reverted && e.timestamp > (parts.get(recordKey(e)) ?? '\uffff'));
  return new Set(later.map(recordKey)).size;
}

export type RevertBatchResult = { ok: true; undone: number; kept: number } | { ok: false; error: string };

/**
 * Undoes a whole bulk import in one transaction: added rows go, updated rows get their old values back.
 * Left alone (`kept`): a location assignment or payer that other enrollments now depend on, a location that has
 * providers now, and rows whose provider or location was deleted since.
 */
export async function revertBatch(logId: string): Promise<RevertBatchResult> {
  return db.transaction('rw', [db.providers, db.locations, db.assignments, db.enrollments, db.payers, db.logins, db.doc_files, db.audit_log], async (): Promise<RevertBatchResult> => {
    const head = await db.audit_log.get(logId);
    if (!head || !isBatchImport(head)) return { ok: false, error: 'Entry not found.' };
    if (head.reverted) return { ok: false, error: 'Already reverted.' };
    const parts = (await db.audit_log.where('timestamp').belowOrEqual(head.timestamp).toArray())
      .filter((e) => e.batch_id === head.batch_id && isBatchPart(e) && !e.reverted)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const undoId = newId();
    let undone = 0;
    let kept = 0;
    // A provider this import added stays, with their locations, once they have enrollments, logins or files.
    const added = new Set(parts.filter((e) => e.entity_type === 'providers' && e.action_type === 'CREATE').map((e) => e.entity_id));
    const inUse = async (id: string) => added.has(id) && ((await db.enrollments.where('provider_id').equals(id).count()) > 0 || (await db.logins.where('provider_id').equals(id).count()) > 0 || (await db.doc_files.where('owner_id').equals(id).count()) > 0);
    // Enrollments first, so an assignment can be checked for what still uses it.
    for (const e of [...parts.filter((x) => x.entity_type === 'enrollments'), ...parts.filter((x) => x.entity_type !== 'enrollments')]) {
      const t = e.entity_type as EntityTable;
      const [provider_id, location_id] = e.entity_id.split('|');
      if (e.action_type === 'CREATE') {
        if ((t === 'assignments' || t === 'providers') && await inUse(provider_id)) { kept++; continue; }
        // Locations given to the provider after the import go too.
        if (t === 'providers') for (const a of await db.assignments.where('provider_id').equals(provider_id).toArray()) await remove('assignments', [a.provider_id, a.location_id], 'revert', 'REVERT', false, undoId);
        if (t === 'assignments' && await db.enrollments.where({ provider_id, location_id }).count()) { kept++; continue; }
        if (t === 'payers' && await db.enrollments.where('payer_id').equals(e.entity_id).count()) { kept++; continue; }
        if (t === 'locations' && (await db.assignments.where('location_id').equals(e.entity_id).count() || await db.enrollments.where('location_id').equals(e.entity_id).count() || await db.doc_files.where('owner_id').equals(e.entity_id).count())) { kept++; continue; }
        await remove(t, parseKey(t, e.entity_id), 'revert', 'REVERT', false, undoId);
      } else {
        const still = t === 'locations' ? await db.locations.get(e.entity_id) : (await db.providers.get(provider_id)) && (await db.locations.get(location_id));
        if (!still) { kept++; continue; }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await upsert(t, e.snapshot_before as any, 'revert', 'REVERT', undoId);
      }
      await db.audit_log.update(e.log_id, { reverted: true });
      undone++;
    }
    await logBatch('REVERT', undoId, `Undid import: ${head.entity_label}`, 'revert', []);
    await db.audit_log.update(logId, { reverted: true });
    return { ok: true, undone, kept };
  });
}

const pruneCutoff = (days: number, now: Date) => new Date(now.getTime() - days * DAY_MS).toISOString();
/** How many entries a prune would delete. */
export const countOlderThan = (days = PRUNE_DAYS, now = new Date()): Promise<number> => db.audit_log.where('timestamp').below(pruneCutoff(days, now)).count();

/** Deletes entries older than `days`, and the removed files only they could bring back. Returns how many entries went. */
export async function pruneOlderThan(days = PRUNE_DAYS, now = new Date()): Promise<number> {
  const gone = await db.audit_log.where('timestamp').below(pruneCutoff(days, now)).delete();
  await purgeFiles();
  return gone;
}

const SSN_DIGITS = /\b(\d{3})-?(\d{2})-?(\d{4})\b/g;
/** Text for one diff cell. SSN fields and anything shaped like a full SSN come out masked. */
export function showValue(field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  if (/ssn/i.test(field) && !s.startsWith('***')) return maskSsn(s.replace(/\D/g, '').slice(-4));
  return s.replace(SSN_DIGITS, (_m, _a, _b, last4: string) => maskSsn(last4));
}

export const AUDIT_CSV_HEADERS = ['timestamp', 'action_type', 'entity_type', 'entity_id', 'entity_label', 'source', 'field', 'before', 'after', 'reverted'];

/** One row per changed field (one row for entries with no field changes). Snapshots are left out. */
export function auditCsv(entries: AuditEntry[]): string {
  const rows: string[][] = [];
  for (const e of [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    const base = [e.timestamp, e.action_type, e.entity_type, e.entity_id, e.entity_label, e.source];
    const tail = e.reverted ? 'Yes' : 'No';
    if (!e.changes.length) rows.push([...base, '', '', '', tail]);
    for (const c of e.changes) rows.push([...base, c.field, showValue(c.field, c.before), showValue(c.field, c.after), tail]);
  }
  return toCsv(AUDIT_CSV_HEADERS, rows);
}

export const auditCsvFileName = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `audit-log-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.csv`;
};

export async function logLetter(kind: string, who: string, payer: string): Promise<void> {
  await logAction({ action_type: 'LETTER_GENERATE', entity_type: 'letter', entity_id: kind, entity_label: [kind, who, payer].filter(Boolean).join(', '), source: 'ui', changes: [], snapshot_before: null, reverted: false });
}

/** Names of what went in only, never what the pages say. */
export async function logPacket(who: string, payer: string, parts: string[], fullSsn: boolean): Promise<void> {
  await logAction({
    action_type: 'PACKET_GENERATE', entity_type: 'packet', entity_id: who, entity_label: payer ? `${who}, ${payer}` : who, source: 'ui',
    changes: [{ field: 'contents', before: null, after: parts.join('; ') }, { field: 'full_ssn_filled', before: null, after: fullSsn ? 'Yes' : 'No' }],
    snapshot_before: null, reverted: false,
  });
}

/** Phase 5 hand-off: a filled-PDF batch is logged with counts and names only, never field values. */
export async function logPdfGeneration(templateName: string, labels: string[], fullSsn: boolean, who: 'providers' | 'facilities' = 'providers'): Promise<void> {
  await logAction({
    action_type: 'PDF_FORM_GENERATE', entity_type: 'pdf_form', entity_id: templateName,
    entity_label: `${templateName}: ${labels.length} PDF${labels.length === 1 ? '' : 's'}`, source: 'ui',
    changes: [
      { field: who, before: null, after: labels.join('; ') },
      { field: 'full_ssn_filled', before: null, after: fullSsn ? 'Yes' : 'No' },
    ],
    snapshot_before: null, reverted: false,
  });
}
