import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { recredMonths } from '../../credentialing/enrollments/lifecycle';
import { addDays } from '../../core/model/dates';
import { isTerminated, type Enrollment, type Location, type Payer, type Provider } from '../../core/model/types';
import { billCell } from './billing';

export const DIRECTORY_DAYS = 90;
/** Health plans must have their directory checked every 90 days. Medicare and state Medicaid run on another cycle, so they start off. */
export const directoryDays = (p: Payer): number => p.directory_days ?? (recredMonths({ ...p, recred_months: undefined }) === 60 ? 0 : DIRECTORY_DAYS);

export interface DirectoryRow {
  key: string;
  payer: Payer;
  location: Location;
  /** Who the payer should be listing at this address. */
  providers: Provider[];
  last: string; // YYYY-MM-DD or ''
  due: string; // YYYY-MM-DD, '' = never checked
  isDue: boolean;
}

/** One line per payer and address with someone in network there. Due ones first. */
export function directoryRows(d: { providers: Provider[]; locations: Location[]; enrollments: Enrollment[]; payers: Payer[] }, today: string): DirectoryRow[] {
  const prov = new Map(d.providers.filter((p) => !isTerminated(p)).map((p) => [p.provider_id, p]));
  const loc = new Map(d.locations.filter((l) => !isTerminated(l)).map((l) => [l.location_id, l]));
  const pay = new Map(d.payers.filter(directoryDays).map((p) => [p.payer_id, p]));
  const rows = new Map<string, DirectoryRow>();
  for (const e of d.enrollments) {
    const p = prov.get(e.provider_id), location = loc.get(e.location_id), payer = pay.get(e.payer_id);
    if (!p || !location || !payer || billCell(e, today).state !== 'yes') continue;
    const key = `${payer.payer_id}|${location.location_id}`;
    const last = location.directory_checks?.[payer.payer_id] ?? '';
    const due = last ? addDays(last, directoryDays(payer)) : '';
    const row = rows.get(key) ?? { key, payer, location, providers: [], last, due, isDue: !due || due <= today };
    row.providers.push(p);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => Number(b.isDue) - Number(a.isDue) || a.due.localeCompare(b.due) || a.payer.name.localeCompare(b.payer.name));
}

export async function markChecked(rows: DirectoryRow[], day: string): Promise<void> {
  const byLocation = new Map<string, string[]>();
  for (const r of rows) byLocation.set(r.location.location_id, [...(byLocation.get(r.location.location_id) ?? []), r.payer.payer_id]);
  await db.transaction('rw', db.locations, db.audit_log, async () => {
    for (const [id, payers] of byLocation) {
      const l = await db.locations.get(id);
      if (l) await upsert('locations', { ...l, directory_checks: { ...l.directory_checks, ...Object.fromEntries(payers.map((p) => [p, day])) } }, 'ui');
    }
  });
}
