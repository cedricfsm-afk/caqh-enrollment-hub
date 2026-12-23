import { db } from '../db/db';
import { logAction } from '../db/repo';
import { blankAssignment, blankEnrollment } from '../model/factories';
import {
  isTerminated, type Assignment, type Enrollment, type EnrollmentStatus, type Location, type Payer, type Provider, withoutCaqh,
} from '../model/types';
import { toCsv, toTsv } from './format';
import { GETTERS, PRESETS, payerDef, type ExportPreset, type PresetDef, type RowCtx } from './presets';

export const ALL_STATUSES: EnrollmentStatus[] = ['Draft', 'Submitted', 'In Review', 'Approved', 'Denied'];
/** Default export filter: every status except Denied (design §11). */
export const DEFAULT_STATUSES: EnrollmentStatus[] = ALL_STATUSES.filter((s) => s !== 'Denied');

export interface Snapshot {
  providers: Provider[];
  locations: Location[];
  assignments: Assignment[];
  enrollments: Enrollment[];
  payers: Payer[];
  /** Provider-at-location pairs (pairKey) present only for their Termination requests: they get no "No enrollment" rows. */
  terminationsOnly?: ReadonlySet<string>;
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
  /** Set for a per-payer roster (one payer, its own layout). */
  payer?: Payer;
  /** Shown above the table and used in the file name. */
  title: string;
  fileStem: string;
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

/** Whether a row belongs to a terminated provider or a terminated facility. */
const goneTest = (s: Pick<Snapshot, 'providers' | 'locations'>) => {
  const ids = new Set([...s.providers.filter(isTerminated).map((p) => p.provider_id), ...s.locations.filter(isTerminated).map((l) => l.location_id)]);
  return (r: { provider_id: string; location_id: string }) => ids.has(r.provider_id) || ids.has(r.location_id);
};

/** Termination requests of terminated providers and facilities, which active rosters leave out. */
export const leftOutTerminations = (s: Snapshot): Enrollment[] => {
  const gone = goneTest(s);
  return s.enrollments.filter((e) => e.enrollment_action === 'Termination' && gone(e));
};

/**
 * The snapshot without terminated providers and facilities (and their rows): what active rosters use.
 * `keepTerminations` keeps just their Termination requests, which still have to reach the payer.
 */
export const withoutTerminated = (s: Snapshot, keepTerminations = false): Snapshot => {
  if (!s.providers.some(isTerminated) && !s.locations.some(isTerminated)) return s;
  const gone = goneTest(s);
  const kept = new Set(keepTerminations ? leftOutTerminations(s) : []);
  const pairs = new Set([...kept].map((e) => pairKey(e.provider_id, e.location_id)));
  const needed = new Set([...kept].flatMap((e) => [e.provider_id, e.location_id]));
  return {
    ...s, terminationsOnly: pairs,
    providers: s.providers.filter((p) => !isTerminated(p) || needed.has(p.provider_id)),
    locations: s.locations.filter((l) => !isTerminated(l) || needed.has(l.location_id)),
    assignments: s.assignments.filter((a) => !gone(a) || pairs.has(pairKey(a.provider_id, a.location_id))),
    enrollments: s.enrollments.filter((e) => !gone(e) || kept.has(e)),
  };
};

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

export interface RosterOptions {
  /** Only these provider|location pairs (see pairKey). Omitted: all. */
  pairs?: ReadonlySet<string>;
  /** Only these payer ids. Omitted: every payer of the preset. */
  payers?: ReadonlySet<string>;
  /**
   * Also add one row for each provider-at-location (assignment) that has no enrollment
   * with any of the chosen payers in this preset. Payer and action cells stay blank.
   */
  unenrolled?: boolean;
}

/** Placeholder payer for a "No enrollment" row: its payer cells stay blank. */
const noPayer = (preset: ExportPreset): Payer => ({
  payer_id: '', name: '', category: '', preset, is_custom: false, sort_order: Number.MAX_SAFE_INTEGER,
});

/**
 * Joins the stores into one context per existing enrollment whose payer uses `preset`.
 * Enrollments pointing at a deleted provider, location or payer are skipped.
 * A missing assignment row falls back to a blank one, so its columns show as blank.
 */
export function joinRows(
  s: Snapshot, preset: ExportPreset, statuses: EnrollmentStatus[] = DEFAULT_STATUSES, opts: RosterOptions = {},
): RowCtx[] {
  const { pairs, payers, unenrolled } = opts;
  const prov = new Map(s.providers.map((p) => [p.provider_id, p]));
  const loc = new Map(s.locations.map((l) => [l.location_id, l]));
  const pay = new Map(s.payers.map((p) => [p.payer_id, p]));
  const asg = new Map(s.assignments.map((a) => [pairKey(a.provider_id, a.location_id), a]));
  const want = new Set(statuses);
  const enrolledPairs = new Set<string>();
  const out: RowCtx[] = [];
  for (const e of s.enrollments) {
    const provider = prov.get(e.provider_id);
    const location = loc.get(e.location_id);
    const payer = pay.get(e.payer_id);
    if (!provider || !location || !payer || payer.preset !== preset) continue;
    if (payers && !payers.has(payer.payer_id)) continue;
    const k = pairKey(e.provider_id, e.location_id);
    enrolledPairs.add(k);
    if (!want.has(e.status) || (pairs && !pairs.has(k))) continue;
    const assignment = asg.get(k) ?? blankAssignment(e.provider_id, e.location_id);
    out.push({ provider, location, assignment, enrollment: e, payer });
  }
  if (unenrolled) {
    for (const a of s.assignments) {
      const k = pairKey(a.provider_id, a.location_id);
      const provider = prov.get(a.provider_id);
      const location = loc.get(a.location_id);
      if (!provider || !location || s.terminationsOnly?.has(k) || enrolledPairs.has(k) || (pairs && !pairs.has(k))) continue;
      out.push({
        provider, location, assignment: a, payer: noPayer(preset), noEnrollment: true,
        enrollment: { ...blankEnrollment(a.provider_id, a.location_id, ''), status: 'Draft' },
      });
    }
  }
  const cmp = cmpText;
  return out.sort((a, b) =>
    a.payer.sort_order - b.payer.sort_order
    || cmp(a.provider.legal_last_name, b.provider.legal_last_name)
    || cmp(a.provider.legal_first_name, b.provider.legal_first_name)
    || cmp(a.location.service_location_name, b.location.service_location_name));
}

function toTable(rows: RowCtx[], def: PresetDef, extra: Pick<RosterTable, 'preset' | 'payer' | 'title' | 'fileStem'>): RosterTable {
  const req = new Set(def.required);
  let missingCount = 0;
  const out = rows.map((r): RosterRow => {
    const cells = def.columns.map((h): RosterCell => {
      const value = (GETTERS[h]?.(r, def) ?? '').trim();
      const required = (req.has(h) || !!def.requiredWhen?.[h]?.(r)) && !(h.startsWith('CAQH_') && withoutCaqh(r.provider));
      const missing = required && !value;
      if (missing) missingCount++;
      return { value, required, missing };
    });
    return {
      key: `${r.provider.provider_id}|${r.location.location_id}|${r.payer.payer_id}`,
      label: `${providerName(r.provider)} · ${locationName(r.location)} · ${r.noEnrollment ? 'No enrollment' : r.payer.name}`,
      cells,
    };
  });
  return { ...extra, headers: def.columns, rows: out, missingCount };
}

/** Roster for a whole template family (the 3 spec layouts). */
export function buildRoster(
  s: Snapshot, preset: ExportPreset, statuses?: EnrollmentStatus[], opts?: RosterOptions,
): RosterTable {
  const def = PRESETS[preset];
  return toTable(joinRows(s, preset, statuses, opts), def, { preset, title: def.label, fileStem: def.fileStem });
}

/**
 * Roster for one payer in its own layout. "No enrollment" rows (opts.unenrolled) are
 * assigned providers with no enrollment at this payer; they keep the payer's name.
 * null when the payer has no columns.
 */
export function buildPayerRoster(
  s: Snapshot, payer: Payer, statuses?: EnrollmentStatus[], opts: Omit<RosterOptions, 'payers'> = {},
): RosterTable | null {
  const def = payerDef(payer);
  if (!def) return null;
  // Join against this payer only, whatever its template, so every payer gets its own file.
  const only: Snapshot = { ...s, payers: [{ ...payer, preset: def.id }] };
  const rows = joinRows(only, def.id, statuses, { ...opts, payers: new Set([payer.payer_id]) })
    .map((r) => (r.noEnrollment ? { ...r, payer } : r));
  return toTable(rows, def, { preset: def.id, payer, title: def.label, fileStem: def.fileStem });
}

const values = (t: RosterTable) => t.rows.map((r) => r.cells.map((c) => c.value));
export const rosterCsv = (t: RosterTable): string => toCsv(t.headers, values(t));
export const rosterTsv = (t: RosterTable): string => toTsv(t.headers, values(t));

/** One table → its CSV; several → a .zip with one CSV per preset. */
export async function packageRosterCsv(tables: RosterTable[], now: Date): Promise<{ name: string; blob: Blob }> {
  if (tables.length === 1) {
    return { name: stemFileName(tables[0].fileStem, now), blob: new Blob([rosterCsv(tables[0])], { type: 'text/csv;charset=utf-8' }) };
  }
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();
  for (const t of tables) {
    let name = stemFileName(t.fileStem, now);
    for (let i = 2; used.has(name); i++) name = stemFileName(`${t.fileStem}-${i}`, now);
    used.add(name);
    zip.file(name, rosterCsv(t));
  }
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  return { name: stemFileName('payers', now).replace(/\.csv$/, '.zip'), blob };
}

export const stemFileName = (stem: string, now: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `roster-${stem}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.csv`;
};
export const rosterFileName = (preset: ExportPreset, now: Date): string => stemFileName(PRESETS[preset].fileStem, now);

/** Audit entry for an export: counts only, never row values. */
export async function logRosterExport(t: RosterTable, format: 'CSV' | 'TSV', blockedRows = 0): Promise<void> {
  const flag = blockedRows ? `, flagged: ${blockedRows} BLOCKED` : '';
  await logAction({
    action_type: 'BULK_ROSTER_EXPORT', entity_type: 'roster', entity_id: t.payer?.payer_id ?? t.preset,
    entity_label: `${t.title}: ${t.rows.length} rows (${format}${flag})`, source: 'ui',
    changes: [
      { field: 'rows', before: null, after: t.rows.length }, { field: 'blank_required', before: null, after: t.missingCount },
      ...(blockedRows ? [{ field: 'blocked_rows', before: null, after: blockedRows }] : []),
    ],
    snapshot_before: null, reverted: false,
  });
}
