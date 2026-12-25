import type { Assignment, Enrollment, Location, Payer, Provider } from '../model/types';
import { db } from './db';

/** Every record that rosters, readiness checks and reports work from. */
export interface Snapshot {
  providers: Provider[];
  locations: Location[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
  /** Provider-at-location pairs (pairKey) present only for their Termination requests: they get no "No enrollment" rows. */
  terminationsOnly?: ReadonlySet<string>;
}

export async function loadSnapshot(): Promise<Snapshot> {
  const [providers, locations, assignments, enrollments, payers] = await Promise.all([
    db.providers.toArray(), db.locations.toArray(), db.assignments.toArray(), db.enrollments.toArray(), db.payers.toArray(),
  ]);
  return { providers, locations, assignments, enrollments, payers };
}
