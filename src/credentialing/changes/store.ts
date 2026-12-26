import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import type { ChangeNotice, RecordChange } from '../../core/model/types';

/** Whose change it is: one of the two is set. */
export interface ChangeOwner { provider_id: string | null; location_id: string | null }

/** Read-modify-write on the saved row, so two quick edits never undo each other. */
async function patch(o: ChangeOwner, fn: (l: RecordChange[]) => RecordChange[]): Promise<void> {
  await db.transaction('rw', db.providers, db.locations, db.audit_log, async () => {
    if (o.provider_id) {
      const p = await db.providers.get(o.provider_id);
      if (p) await upsert('providers', { ...p, changes: fn(p.changes ?? []) }, 'ui');
    } else if (o.location_id) {
      const l = await db.locations.get(o.location_id);
      if (l) await upsert('locations', { ...l, changes: fn(l.changes ?? []) }, 'ui');
    }
  });
}

export const addChange = (o: ChangeOwner, c: RecordChange) => patch(o, (l) => [c, ...l]);
export const removeChange = (o: ChangeOwner, id: string) => patch(o, (l) => l.filter((c) => c.id !== id));
export const patchNotice = (o: ChangeOwner, id: string, noticeId: string, next: Partial<ChangeNotice>) =>
  patch(o, (l) => l.map((c) => (c.id === id ? { ...c, notices: c.notices.map((n) => (n.id === noticeId ? { ...n, ...next } : n)) } : c)));
