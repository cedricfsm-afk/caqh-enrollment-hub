import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import type { Enrollment, Location, Provider } from '../../core/model/types';

/** Turns the picked enrollments into Termination requests. Reads each again, so a newer edit is not lost. */
async function endEnrollments(picked: Enrollment[], reason: string): Promise<void> {
  for (const k of picked) {
    const e = await db.enrollments.get([k.provider_id, k.location_id, k.payer_id]);
    if (e) await upsert('enrollments', { ...e, enrollment_action: 'Termination', termination_reason: reason.trim() || e.termination_reason }, 'ui');
  }
}

/** Terminates the provider and ends the picked enrollments, all or nothing. */
export async function terminateProvider(provider: Provider, date: string, picked: Enrollment[], reason: string): Promise<void> {
  await db.transaction('rw', db.providers, db.enrollments, db.audit_log, async () => {
    await endEnrollments(picked, reason);
    await upsert('providers', { ...provider, status: 'Terminated', termination_date: date }, 'ui');
  });
}

/** Terminates the facility and ends the picked enrollments there, all or nothing. Its providers stay active. */
export async function terminateLocation(location: Location, date: string, picked: Enrollment[], reason: string): Promise<void> {
  await db.transaction('rw', db.locations, db.enrollments, db.audit_log, async () => {
    await endEnrollments(picked, reason);
    await upsert('locations', { ...location, status: 'Terminated', termination_date: date }, 'ui');
  });
}
