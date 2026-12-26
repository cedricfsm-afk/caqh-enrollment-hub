import { db } from './db';
import { newId } from '../model/id';
import { maskSsn } from '../model/ssn';
import { countEdit } from './backup-status';
import { LOGIN_SECRET_FIELDS, type ProviderLogin } from '../model/login';
import {
  isTerminated, type Assignment, type AuditAction, type AuditChange, type AuditEntry, type Enrollment, type Location, type Payer, type Provider, type StoredFile,
} from '../model/types';

export type EntityTable = 'providers' | 'locations' | 'assignments' | 'enrollments' | 'payers' | 'logins' | 'doc_files';
export type Source = 'ui' | 'import' | 'sample' | 'restore' | 'revert';
export const ENTITY_TABLES: EntityTable[] = ['providers', 'locations', 'assignments', 'enrollments', 'payers', 'logins', 'doc_files'];
type EntityOf<T extends EntityTable> = {
  providers: Provider; locations: Location; assignments: Assignment; enrollments: Enrollment; payers: Payer; logins: ProviderLogin; doc_files: StoredFile;
}[T];
export type Key = string | [string, string] | [string, string, string];

export function keyOf(table: EntityTable, e: Record<string, unknown>): Key {
  switch (table) {
    case 'providers': return e.provider_id as string;
    case 'locations': return e.location_id as string;
    case 'payers': return e.payer_id as string;
    case 'logins': return e.login_id as string;
    case 'doc_files': return e.file_id as string;
    case 'assignments': return [e.provider_id as string, e.location_id as string];
    case 'enrollments': return [e.provider_id as string, e.location_id as string, e.payer_id as string];
  }
}

export const idString = (k: Key) => (Array.isArray(k) ? k.join('|') : k);

function labelOf(table: EntityTable, e: Record<string, unknown>): string {
  if (table === 'providers') return [e.legal_last_name, e.legal_first_name].filter(Boolean).join(', ');
  if (table === 'locations') return String(e.service_location_name || e.group_name || '');
  if (table === 'payers') return String(e.name ?? '');
  if (table === 'logins') return String(e.site ?? '');
  if (table === 'doc_files') return String(e.doc_type ?? '');
  return idString(keyOf(table, e));
}

/** A login is named after its site and its provider: "CAQH, Rivera, Alicia". A file, after its document and its owner. */
async function fullLabel(t: EntityTable, e: Record<string, unknown>): Promise<string> {
  const of: EntityTable = t === 'doc_files' && e.owner_type === 'location' ? 'locations' : 'providers';
  const id = t === 'logins' ? e.provider_id : t === 'doc_files' ? e.owner_id : undefined;
  const owner = id ? await db.table(of).get(id as string) as Record<string, unknown> | undefined : undefined;
  return [labelOf(t, e), owner && labelOf(of, owner)].filter(Boolean).join(', ');
}
/** Tables one write needs. */
const scope = (t: EntityTable) => (t === 'logins' ? [db.logins, db.providers, db.audit_log] : t === 'doc_files' ? [db.doc_files, db.providers, db.locations, db.audit_log] : [db.table(t), db.audit_log]);

/** Copy safe for the audit log: no SSN ciphertext, no full SSN, nothing encrypted of a login. */
function scrub(e: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!e) return null;
  const { ssn_encrypted: _drop, who_encrypted: _who, secret_encrypted: _secret, ...rest } = e;
  void [_drop, _who, _secret];
  return rest;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function diff(before: Record<string, unknown>, after: Record<string, unknown>): AuditChange[] {
  const changes: AuditChange[] = [];
  const ssnChanged = !same(before.ssn_encrypted, after.ssn_encrypted) || before.ssn_last4 !== after.ssn_last4;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const k of keys) {
    if (k === 'ssn_encrypted' || k === 'ssn_last4') continue;
    if ((LOGIN_SECRET_FIELDS as readonly string[]).includes(k)) {
      // Says that it changed, never what it was or is.
      const field = k === 'who_encrypted' ? 'username or code contact' : k === 'secret_encrypted' ? 'password or notes' : '';
      if (field && !same(before[k], after[k])) changes.push({ field, before: before[k] ? 'Hidden' : '', after: after[k] ? 'Changed (hidden)' : '' });
      continue;
    }
    if (!same(before[k], after[k])) changes.push({ field: k, before: before[k], after: after[k] });
  }
  if (ssnChanged && ('ssn_last4' in after || 'ssn_encrypted' in after)) {
    changes.push({
      field: 'ssn',
      before: maskSsn(String(before.ssn_last4 ?? '')),
      after: maskSsn(String(after.ssn_last4 ?? '')),
    });
  }
  return changes;
}

/** Inverse of idString: compound keys are stored joined with "|". */
export function parseKey(t: EntityTable, id: string): Key {
  if (t === 'assignments') return id.split('|') as [string, string];
  if (t === 'enrollments') return id.split('|') as [string, string, string];
  return id;
}

function table(t: EntityTable) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return db.table(t) as any;
}

export async function logAction(entry: Omit<AuditEntry, 'log_id' | 'timestamp'>): Promise<void> {
  await db.audit_log.add({ ...entry, log_id: newId(), timestamp: new Date().toISOString() });
}

let lastTs = 0;
/** Strictly increasing ISO timestamps so log order is stable within one millisecond. */
function nextTimestamp(): string {
  lastTs = Math.max(Date.now(), lastTs + 1);
  return new Date(lastTs).toISOString();
}

async function write(
  action: AuditAction, t: EntityTable, id: Key, label: string, source: string,
  changes: AuditChange[], before: Record<string, unknown> | null, keepSsn = false, batchId?: string,
) {
  await db.audit_log.add({
    log_id: newId(), timestamp: nextTimestamp(), action_type: action, entity_type: t,
    entity_id: idString(id), entity_label: label, source, changes,
    snapshot_before: keepSsn ? before : scrub(before ?? undefined),
    reverted: false, ...(batchId ? { batch_id: batchId } : {}),
  });
  countEdit();
}

/** Entity type of the one entry that stands for a whole batch; its entity_id is the batch_id. */
export const BATCH_ENTITY = 'import_batch';

/** The entry the Audit Log shows for a batch. Write it after the batch's own entries, in the same transaction. */
export async function logBatch(action: AuditAction, batchId: string, label: string, source: Source, changes: AuditChange[]): Promise<void> {
  await db.audit_log.add({
    log_id: newId(), timestamp: nextTimestamp(), action_type: action, entity_type: BATCH_ENTITY, entity_id: batchId,
    entity_label: label, source, changes, snapshot_before: null, reverted: false, batch_id: batchId,
  });
}

export async function upsert<T extends EntityTable>(
  t: T, entity: EntityOf<T>, source: Source, action?: AuditAction, batchId?: string,
): Promise<void> {
  const e = entity as unknown as Record<string, unknown>;
  const key = keyOf(t, e);
  await db.transaction('rw', scope(t), async () => {
    const before = (await table(t).get(key)) as Record<string, unknown> | undefined;
    if (before) {
      const changes = diff(before, e);
      if (!changes.length) return;
      await table(t).put(entity);
      await write(action ?? 'UPDATE', t, key, await fullLabel(t, e), source, changes, before, false, batchId);
    } else {
      await table(t).put(entity);
      await write(action ?? 'CREATE', t, key, await fullLabel(t, e), source, [], null, false, batchId);
    }
  });
}

/**
 * Deletes one row and logs it with a snapshot. `keepSsn` keeps the SSN ciphertext in the snapshot
 * (provider hard delete) or a login's encrypted values, so undoing the delete brings them back; they stay encrypted.
 */
export async function remove(
  t: EntityTable, id: Key, source: Source | string, action: AuditAction = 'DELETE', keepSsn = false, batchId?: string,
): Promise<void> {
  await db.transaction('rw', scope(t), async () => {
    const before = (await table(t).get(id)) as Record<string, unknown> | undefined;
    if (!before) return;
    await table(t).delete(id);
    await write(action, t, id, await fullLabel(t, before), source, [], before, keepSsn, batchId);
  });
}

/** Source on the audit entries of a provider hard delete (the provider and its assignments, enrollments, logins and files). */
export const DELETE_PROVIDER_SOURCE = 'delete-provider';

/** Takes an owner's files off the list. The files themselves stay until the log entry that can bring them back is gone (purgeFiles). */
async function removeFiles(ownerId: string, source: string): Promise<void> {
  for (const f of await db.doc_files.where('owner_id').equals(ownerId).toArray()) await remove('doc_files', f.file_id, source);
}

/** Hard delete: the provider, its assignments, enrollments, logins and files, each logged so one revert brings all back. */
export async function deleteProvider(providerId: string): Promise<void> {
  await db.transaction('rw', [db.providers, db.locations, db.assignments, db.enrollments, db.logins, db.doc_files, db.audit_log], async () => {
    await removeFiles(providerId, DELETE_PROVIDER_SOURCE);
    for (const l of await db.logins.where('provider_id').equals(providerId).toArray()) {
      await remove('logins', l.login_id, DELETE_PROVIDER_SOURCE, 'DELETE', true);
    }
    for (const e of await db.enrollments.where('provider_id').equals(providerId).toArray()) {
      await remove('enrollments', keyOf('enrollments', e as unknown as Record<string, unknown>), DELETE_PROVIDER_SOURCE);
    }
    for (const a of await db.assignments.where('provider_id').equals(providerId).toArray()) {
      await remove('assignments', keyOf('assignments', a as unknown as Record<string, unknown>), DELETE_PROVIDER_SOURCE);
    }
    await remove('providers', providerId, DELETE_PROVIDER_SOURCE, 'DELETE', true);
  });
}

/** Source on the audit entries of a facility delete (the facility and its assignments, enrollments and files). */
export const DELETE_LOCATION_SOURCE = 'delete-facility';

/** A group's contracts sit on one of its locations. When that one goes, another with the same Tax ID takes them and their files. */
async function handOverSetup(l: Location): Promise<void> {
  if (!l.payer_setup || !l.ein_tin) return;
  const same = (await db.locations.toArray()).filter((x) => x.location_id !== l.location_id && x.ein_tin === l.ein_tin);
  const heir = same.find((x) => !isTerminated(x)) ?? same[0];
  if (!heir) return;
  await upsert('locations', { ...heir, payer_setup: { ...l.payer_setup, ...heir.payer_setup } }, 'ui');
  for (const f of await db.doc_files.where('owner_id').equals(l.location_id).toArray()) if (f.enrollment) await upsert('doc_files', { ...f, owner_id: heir.location_id }, 'ui');
}

/**
 * Deletes a facility with its assignments, enrollments and files, each logged so one revert brings all back.
 * Providers stay. One whose primary location this was gets another as primary.
 */
export async function deleteLocation(locationId: string): Promise<void> {
  await db.transaction('rw', [db.providers, db.locations, db.assignments, db.enrollments, db.doc_files, db.audit_log], async () => {
    const gone = await db.locations.get(locationId);
    if (gone) await handOverSetup(gone);
    await removeFiles(locationId, DELETE_LOCATION_SOURCE);
    for (const e of await db.enrollments.where('location_id').equals(locationId).toArray()) {
      await remove('enrollments', keyOf('enrollments', e as unknown as Record<string, unknown>), DELETE_LOCATION_SOURCE);
    }
    const closed = new Set((await db.locations.toArray()).filter(isTerminated).map((l) => l.location_id));
    for (const a of await db.assignments.where('location_id').equals(locationId).toArray()) {
      await remove('assignments', [a.provider_id, a.location_id], DELETE_LOCATION_SOURCE);
      if (!a.is_primary_location) continue;
      const rest = await db.assignments.where('provider_id').equals(a.provider_id).toArray();
      const next = rest.find((x) => !closed.has(x.location_id)) ?? rest[0];
      if (next && !rest.some((x) => x.is_primary_location)) await upsert('assignments', { ...next, is_primary_location: true }, 'ui');
    }
    await remove('locations', locationId, DELETE_LOCATION_SOURCE);
  });
}
