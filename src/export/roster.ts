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

/**
 * Joins the stores into one context per existing enrollment whose payer uses `preset`.
 * Enrollments pointing at a deleted provider, location or payer are skipped.
 * A missing assignment row falls back to a blank one, so its columns show as blank.
 */
export function joinRows(s: Snapshot, preset: ExportPreset, statuses: EnrollmentStatus[] = DEFAULT_STATUSES): RowCtx[] {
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
    const assignment = asg.get(`${e.provider_id}|${e.location_id}`) ?? blankAssignment(e.provider_id, e.location_id);
    out.push({ provider, location, assignment, enrollment: e, payer });
  }
  const cmp = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  return out.sort((a, b) =>
    a.payer.sort_order - b.payer.sort_order
    || cmp(a.provider.legal_last_name, b.provider.legal_last_name)
    || cmp(a.provider.legal_first_name, b.provider.legal_first_name)
    || cmp(a.location.service_location_name, b.location.service_location_name));
}

export function buildRoster(s: Snapshot, preset: ExportPreset, statuses?: EnrollmentStatus[]): RosterTable {
  const def = PRESETS[preset];
  const req = new Set(def.required);
  let missingCount = 0;
  const rows = joinRows(s, preset, statuses).map((r): RosterRow => {
    const cells = def.columns.map((h): RosterCell => {
      const value = (GETTERS[h]?.(r, def) ?? '').trim();
      const required = req.has(h) || !!def.requiredWhen?.[h]?.(r);
      const missing = required && !value;
      if (missing) missingCount++;
      return { value, required, missing };
    });
    const name = [r.provider.legal_last_name, r.provider.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';
    return {
      key: `${r.provider.provider_id}|${r.location.location_id}|${r.payer.payer_id}`,
      label: `${name} · ${r.location.service_location_name || r.location.group_name || 'Untitled location'} · ${r.payer.name}`,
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
