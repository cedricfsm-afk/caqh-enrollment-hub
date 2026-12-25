import { db } from '../../core/db/db';
import { logBatch, upsert } from '../../core/db/repo';
import { addDays, parseDate, todayIso } from '../../core/model/dates';
import { cleanState } from '../../core/model/credentials';
import { newId } from '../../core/model/id';
import { isTerminated, type Enrollment, type Location, type Provider } from '../../core/model/types';
import { columnOf, readCsvRows } from './csv-stream';
import { ListError } from './exclusions';

export const REVAL_META = 'medicare_dates_checked';
/** Dates this far in the past are most likely a cycle that is already done. */
const STALE_DAYS = 180;

export interface RevalChange {
  id: string;
  kind: 'provider' | 'group';
  who: string;
  where: string;
  state: string;
  before: string;
  after: string;
  /** Old enough that the user should look before taking it. */
  stale: boolean;
}
export interface RevalPlan { changes: RevalChange[]; rows: number; matched: number; tbd: number }

const place = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';

/** Reads CMS's Revalidation Due Date List and finds our Medicare enrollments and groups by NPI and state. Changes nothing. */
export async function planRevalidation(file: Blob, all: { providers: Provider[]; locations: Location[]; enrollments: Enrollment[] }, onProgress?: (d: number) => void, today = todayIso()): Promise<RevalPlan> {
  const data = { ...all, locations: all.locations.filter((l) => !isTerminated(l)) };
  const prov = new Map(data.providers.filter((p) => !isTerminated(p) && p.individual_npi).map((p) => [p.provider_id, p]));
  const loc = new Map(data.locations.map((l) => [l.location_id, l]));
  const wanted = new Set([...[...prov.values()].map((p) => p.individual_npi), ...data.locations.map((l) => l.group_npi)].filter(Boolean));
  const dates = new Map<string, Map<string, string>>(); // NPI → state → due
  let at = { npi: -1, due: -1, adj: -1, state: -1 };
  let rows = 0, tbd = 0;
  const hit = new Set<string>();
  await readCsvRows(file, (c, n) => {
    if (n === 0) {
      at = {
        npi: columnOf(c, 'National Provider Identifier', 'NPI'), due: columnOf(c, 'Revalidation Due Date', 'Due Date', 'Individual Due Date'),
        adj: columnOf(c, 'Adjusted Due Date'), state: columnOf(c, 'Enrollment State Code', 'State', 'Enrollment State'),
      };
      if (at.npi < 0 || (at.due < 0 && at.adj < 0)) throw new ListError('This is not the CMS revalidation list: it has no NPI and due date columns.');
      return;
    }
    rows++;
    const npi = (c[at.npi] ?? '').trim();
    if (!wanted.has(npi)) return;
    hit.add(npi);
    const read = (i: number) => (i < 0 ? '' : parseDate((c[i] ?? '').trim().split(/[ T]/)[0]) ?? '');
    const due = read(at.adj) || read(at.due);
    if (!due) { tbd++; return; }
    const st = at.state < 0 ? '' : cleanState(c[at.state]);
    const m = dates.get(npi) ?? new Map<string, string>();
    // Several enrollments in one state: the earliest date still ahead matters most.
    const old = m.get(st);
    if (!old || (old < today ? due > old : due >= today && due < old)) m.set(st, due);
    dates.set(npi, m);
  }, onProgress);
  const find = (npi: string, state: string) => { const m = dates.get(npi); return m ? m.get(cleanState(state)) ?? m.get('') ?? (cleanState(state) ? '' : [...m.values()][0]) : ''; };
  const changes: RevalChange[] = [];
  const add = (c: Omit<RevalChange, 'stale'>) => { if (c.after && c.after !== c.before) changes.push({ ...c, stale: c.after < addDays(today, -STALE_DAYS) }); };
  for (const e of data.enrollments) {
    if (e.payer_id !== 'medicare' || e.enrollment_action === 'Termination') continue;
    const p = prov.get(e.provider_id), l = loc.get(e.location_id);
    if (!p || !l) continue;
    add({ id: `${e.provider_id}|${e.location_id}|${e.payer_id}`, kind: 'provider', who: `${p.legal_last_name}, ${p.legal_first_name}`, where: place(l), state: cleanState(l.service_state), before: e.recred_due ?? '', after: find(p.individual_npi, l.service_state) ?? '' });
  }
  for (const l of data.locations) {
    add({ id: l.location_id, kind: 'group', who: l.group_name || place(l), where: place(l), state: cleanState(l.service_state), before: l.medicare_revalidation_due ?? '', after: l.group_npi ? find(l.group_npi, l.service_state) ?? '' : '' });
  }
  return { changes, rows, matched: hit.size, tbd };
}

export async function saveRevalidation(changes: RevalChange[], fileName: string): Promise<void> {
  const batch = newId();
  await db.transaction('rw', [db.enrollments, db.locations, db.audit_log, db.meta], async () => {
    for (const c of changes) {
      if (c.kind === 'provider') {
        const e = await db.enrollments.get(c.id.split('|') as [string, string, string]);
        if (e) await upsert('enrollments', { ...e, recred_due: c.after }, 'import', undefined, batch);
      } else {
        const l = await db.locations.get(c.id);
        if (l) await upsert('locations', { ...l, medicare_revalidation_due: c.after }, 'import', undefined, batch);
      }
    }
    if (changes.length) await logBatch('REVALIDATION_UPDATE', batch, `${changes.length} Medicare due date${changes.length === 1 ? '' : 's'} from ${fileName}`, 'import', []);
    await db.meta.put({ key: REVAL_META, value: todayIso() });
  });
}
