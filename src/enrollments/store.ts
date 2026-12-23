import { db } from '../db/db';
import { upsert } from '../db/repo';
import type { Enrollment } from '../model/types';

export type EnrollmentKey = Pick<Enrollment, 'provider_id' | 'location_id' | 'payer_id'>;

/** Read-modify-write on the saved row, so two quick edits never undo each other. Audited like any edit. */
export async function patchEnrollment(k: EnrollmentKey, fn: (e: Enrollment) => Enrollment): Promise<void> {
  await db.transaction('rw', db.enrollments, db.audit_log, async () => {
    const cur = await db.enrollments.get([k.provider_id, k.location_id, k.payer_id]);
    if (cur) await upsert('enrollments', fn(cur), 'ui');
  });
}
