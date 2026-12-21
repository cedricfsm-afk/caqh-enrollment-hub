import { db } from '../db/db';
import { logAction } from '../db/repo';
import { blankAssignment } from '../model/factories';
import type {
  Assignment, Enrollment, EnrollmentStatus, Location, Payer, Provider,
} from '../model/types';
import { toCsv, toTsv } from './format';
import { GETTERS, PRESETS, type ExportPreset, type RowCtx } from './presets';

export const ALL_STATUSES: EnrollmentStatus[] = ['Draft', 'Submitted', 'In Review', 'Approved', 'Denied'];
/** Default export filter: every status except Denied (design §11). */
export const DEFAULT_STATUSES: EnrollmentStatus[] = ALL_STATUSES.filter((s) => s !== 'Denied');

export interface Snapshot {
  providers: Provider[];
  locations: Location[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
}

export interface RosterCell {
  value: string;
  required: boolean;
  /** Required and blank: shown yellow in the preview. */
  missing: boolean;
}

export interface RosterRow {
  key: string;
  label: string;
  cells: RosterCell[];
}

export interface RosterTable {
  preset: ExportPreset;
  headers: string[];
  rows: RosterRow[];
  missingCount: number;
}

export async function loadSnapshot(): Promise<Snapshot> {
  const [providers, locations, assignments, enrollments, payers] = await Promise.all([
    db.providers.toArray(), db.locations.toArray(), db.assignments.toArray(), db.enrollments.toArray(), db.payers.toArray(),
  ]);
  return { providers, locations, assignments, enrollments, payers };
}

/** Key for one provider at one location (same format as assignments). */
export const pairKey = (providerId: string, locationId: string): string => `${providerId}|${locationId}`;

const cmpText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
export const providerName = (p: Provider): string =>
  [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';
export const locationName = (l: Location): string => l.service_location_name || l.group_name || 'Untitled location';

export interface ScopeLocation {
  location: Location;
  providers: { provider: Provider; key: string }[];
}

/**
 * Export scope picker: every location, each with the providers linked to it.
 * A provider is linked by an assignment, or by an enrollment at that location
 * (so a row is never hidden from the picker just because its assignment is missing).
 */
export function scopeOptions(s: Snapshot): ScopeLocation[] {
  const prov = new Map(s.providers.map((p) => [p.provider_id, p]));
  const byLoc = new Map<string, Set<string>>(s.locations.map((l) => [l.location_id, new Set<string>()]));
  for (const link of [...s.assignments, ...s.enrollments]) {
    if (prov.has(link.provider_id)) byLoc.get(link.location_id)?.add(link.provider_id);
  }
  return s.locations
    .map((location) => ({
      location,
      providers: [...byLoc.get(location.location_id)!]
        .map((id) => prov.get(id)!)
        .sort((a, b) => cmpText(a.legal_last_name, b.legal_last_name) || cmpText(a.legal_first_name, b.legal_first_name))
        .map((provider) => ({ provider, key: pairKey(provider.provider_id, location.location_id) })),
    }))
    .sort((a, b) => cmpText(locationName(a.location), locationName(b.location)));
}

/**
 * Joins the stores into one context per existing enrollment whose payer uses `preset`.
 * Enrollments pointing at a deleted provider, location or payer are skipped.
 * A missing assignment row falls back to a blank one, so its columns show as blank.
 */
export function joinRows(
  s: Snapshot, preset: ExportPreset, statuses: EnrollmentStatus[] = DEFAULT_STATUSES, pairs?: ReadonlySet<string>,
): RowCtx[] {
  const prov = new Map(s.providers.map((p) => [p.provider_id, p]));
  const loc = new Map(s.locations.map((l) => [l.location_id, l]));
  const pay = new Map(s.payers.map((p) => [p.payer_id, p]));
  const asg = new Map(s.assignments.map((a) => [`${a.provider_id}|${a.location_id}`, a]));
  const want = new Set(statuses);
  const out: RowCtx[] = [];
  for (const e of s.enrollments) {
    const provider = prov.get(e.provider_id);
    const location = loc.get(e.location_id);
    const payer = pay.get(e.payer_id);
    if (!provider || !location || !payer || payer.preset !== preset || !want.has(e.status)) continue;
    if (pairs && !pairs.has(pairKey(e.provider_id, e.location_id))) continue;
    const assignment = asg.get(`${e.provider_id}|${e.location_id}`) ?? blankAssignment(e.provider_id, e.location_id);
    out.push({ provider, location, assignment, enrollment: e, payer });
  }
  const cmp = cmpText;
  return out.sort((a, b) =>
    a.payer.sort_order - b.payer.sort_order
    || cmp(a.provider.legal_last_name, b.provider.legal_last_name)
    || cmp(a.provider.legal_first_name, b.provider.legal_first_name)
    || cmp(a.location.service_location_name, b.location.service_location_name));
}

export function buildRoster(
  s: Snapshot, preset: ExportPreset, statuses?: EnrollmentStatus[], pairs?: ReadonlySet<string>,
): RosterTable {
  const def = PRESETS[preset];
  const req = new Set(def.required);
  let missingCount = 0;
  const rows = joinRows(s, preset, statuses, pairs).map((r): RosterRow => {
    const cells = def.columns.map((h): RosterCell => {
      const value = (GETTERS[h]?.(r, def) ?? '').trim();
      const required = req.has(h) || !!def.requiredWhen?.[h]?.(r);
      const missing = required && !value;
      if (missing) missingCount++;
      return { value, required, missing };
    });
    return {
      key: `${r.provider.provider_id}|${r.location.location_id}|${r.payer.payer_id}`,
      label: `${providerName(r.provider)} · ${locationName(r.location)} · ${r.payer.name}`,
      cells,
    };
  });
  return { preset, headers: def.columns, rows, missingCount };
}

const values = (t: RosterTable) => t.rows.map((r) => r.cells.map((c) => c.value));
export const rosterCsv = (t: RosterTable): string => toCsv(t.headers, values(t));
export const rosterTsv = (t: RosterTable): string => toTsv(t.headers, values(t));

export const rosterFileName = (preset: ExportPreset, now: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `roster-${PRESETS[preset].fileStem}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.csv`;
};

/** Audit entry for an export: counts only, never row values. */
export async function logRosterExport(t: RosterTable, format: 'CSV' | 'TSV', blockedRows = 0): Promise<void> {
  const flag = blockedRows ? `, flagged: ${blockedRows} BLOCKED` : '';
  await logAction({
    action_type: 'BULK_ROSTER_EXPORT', entity_type: 'roster', entity_id: t.preset,
    entity_label: `${PRESETS[t.preset].label}: ${t.rows.length} rows (${format}${flag})`, source: 'ui',
    changes: [
      { field: 'rows', before: null, after: t.rows.length }, { field: 'blank_required', before: null, after: t.missingCount },
      ...(blockedRows ? [{ field: 'blocked_rows', before: null, after: blockedRows }] : []),
    ],
    snapshot_before: null, reverted: false,
  });
}
