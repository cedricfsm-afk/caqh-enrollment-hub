import { decryptSsn } from '../../core/crypto/ssn-crypto';
import { db } from '../../core/db/db';
import { todayIso } from '../../core/model/dates';
import type { Assignment, Location, Provider, SheetTemplate } from '../../core/model/types';
import { SSN_FULL, type FillContext } from '../pdf/sources';
import { fillCsv, parseCsv } from '../../files/csv';
import { wantsYN } from './detect';
import { sheetText } from './sources';
import { colIndex, fillXlsx, inspectXlsx, type CellWrites } from '../../files/xlsx';

export interface SheetRun {
  providerIds: string[];
  /** Picked locations, in order. Empty → provider fields only. */
  locationIds: string[];
  /** One row per picked location, with no provider. */
  facilityOnly?: boolean;
  today?: string;
}

export interface PlannedRow { provider: Provider | null; location: Location | null; assignment: Assignment | null }

export interface SheetResult {
  name: string;
  blob: Blob;
  rows: number;
  /** Providers with no row (not assigned to any picked location). */
  skipped: string[];
  /** Cells left alone because the template has a formula there. */
  formulaCells: string[];
}

export const usesFullSsnSheet = (t: Pick<SheetTemplate, 'mapping'>): boolean => Object.values(t.mapping).includes(SSN_FULL);

const label = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || '(no name)';
const byName = (a: Provider, b: Provider) => label(a).localeCompare(label(b));

/**
 * provider_location: one row per picked provider at each picked location they are assigned to,
 * grouped by location. provider: one row per provider, using their primary picked location
 * (else the first picked one they are assigned to, else the first picked location).
 */
export async function planRows(mode: SheetTemplate['row_mode'], run: SheetRun): Promise<{ rows: PlannedRow[]; skipped: string[] }> {
  if (run.facilityOnly) {
    const own = (await db.locations.bulkGet(run.locationIds)).filter((l): l is Location => !!l);
    return { rows: own.map((location) => ({ provider: null, location, assignment: null })), skipped: [] };
  }
  const providers = (await db.providers.bulkGet(run.providerIds)).filter((p): p is Provider => !!p).sort(byName);
  const locations = (await db.locations.bulkGet(run.locationIds)).filter((l): l is Location => !!l);
  const assignments = await db.assignments.where('provider_id').anyOf(providers.map((p) => p.provider_id)).toArray();
  const asg = (p: string, l: string) => assignments.find((a) => a.provider_id === p && a.location_id === l) ?? null;
  const rows: PlannedRow[] = [];
  const skipped: string[] = [];
  if (!locations.length) return { rows: providers.map((provider) => ({ provider, location: null, assignment: null })), skipped };
  if (mode === 'provider_location') {
    for (const location of locations) {
      for (const provider of providers) {
        const assignment = asg(provider.provider_id, location.location_id);
        if (assignment) rows.push({ provider, location, assignment });
      }
    }
    for (const p of providers) if (!rows.some((r) => r.provider === p)) skipped.push(label(p));
    return { rows, skipped };
  }
  for (const provider of providers) {
    const mine = locations.map((l) => ({ l, a: asg(provider.provider_id, l.location_id) })).filter((x) => x.a);
    const pick = mine.find((x) => x.a!.is_primary_location) ?? mine[0];
    rows.push(pick ? { provider, location: pick.l, assignment: pick.a } : { provider, location: locations[0], assignment: null });
  }
  return { rows, skipped };
}

const safe = (s: string) => s.trim().replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'Roster';

/** `[TemplateName]_[YYYY-MM-DD].xlsx` (or .csv) */
export const sheetFileName = (t: Pick<SheetTemplate, 'name' | 'kind'>, today: string): string => `${safe(t.name)}_${today}.${t.kind}`;

/** Column headers keyed by letter, for Y/N detection. */
async function headersOf(t: SheetTemplate): Promise<Map<string, string>> {
  let head: string[][] = [];
  if (t.kind === 'csv') head = parseCsv(new TextDecoder().decode(t.file_bytes)).rows;
  else {
    const r = await inspectXlsx(t.file_bytes);
    head = r.ok ? (r.sheets.find((s) => s.name === t.sheet_name)?.head ?? []) : [];
  }
  const row = head[t.header_row - 1] ?? [];
  return new Map(Object.keys(t.mapping).map((k) => [k, row[colIndex(k)] ?? '']));
}

/** Fills the template: mapped columns only, starting at first_data_row. */
export async function generateSheet(t: SheetTemplate, run: SheetRun): Promise<SheetResult> {
  const today = run.today ?? todayIso();
  const { rows, skipped } = await planRows(t.row_mode, run);
  const headers = await headersOf(t);
  const needSsn = usesFullSsnSheet(t);
  const ssnCache = new Map<string, string>();
  const writes: CellWrites = new Map();
  for (const [i, r] of rows.entries()) {
    let ssnFull = '';
    if (needSsn && r.provider?.ssn_encrypted) {
      ssnFull = ssnCache.get(r.provider.provider_id) ?? await decryptSsn(r.provider.ssn_encrypted);
      ssnCache.set(r.provider.provider_id, ssnFull);
    }
    const ctx: FillContext = { provider: r.provider, location: r.location, assignment: r.assignment, ssnFull, today };
    const cols = new Map<number, string>();
    for (const [letter, key] of Object.entries(t.mapping)) {
      if (!key) continue;
      cols.set(colIndex(letter), sheetText(key, ctx, wantsYN(headers.get(letter) ?? '')));
    }
    // CSV writes are 0-based rows; xlsx rows are 1-based.
    writes.set(t.kind === 'csv' ? t.first_data_row - 1 + i : t.first_data_row + i, cols);
  }
  const name = sheetFileName(t, today);
  if (t.kind === 'csv') {
    const text = fillCsv(parseCsv(new TextDecoder().decode(t.file_bytes)), writes);
    return { name, blob: new Blob([text], { type: 'text/csv' }), rows: rows.length, skipped, formulaCells: [] };
  }
  const info = await inspectXlsx(t.file_bytes);
  const sheet = info.ok ? info.sheets.find((s) => s.name === t.sheet_name) : undefined;
  if (!sheet) throw new Error(`Sheet "${t.sheet_name}" is not in this workbook.`);
  const out = await fillXlsx(t.file_bytes, sheet.path, writes, t.header_row);
  return {
    name, rows: rows.length, skipped, formulaCells: out.formulaCells,
    blob: new Blob([out.bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  };
}
