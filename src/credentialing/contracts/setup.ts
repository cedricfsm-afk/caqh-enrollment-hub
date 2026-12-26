import { db } from '../../core/db/db';
import { upsert } from '../../core/db/repo';
import { locationName } from '../../core/model/names';
import { digitsOnly } from '../../core/model/ssn';
import { isTerminated, type Enrollment, type Location, type Payer, type PayerSetup, type SetupStatus, type StoredFile } from '../../core/model/types';
import { isInNetwork } from '../enrollments/lifecycle';

export const BLANK_SETUP: PayerSetup = { contract: '', effective: '', renewal: '', fee_schedule: '', eft: '', era: '', edi: '', claims_id: '', notes: '' };
export const CONTRACT_FILE = 'Contract';
export const FEE_FILE = 'Fee Schedule';
export const LINKS = [['eft', 'EFT'], ['era', 'ERA'], ['edi', 'EDI']] as const;

/** Locations under one Tax ID. A payer signs with the group, not with each address. */
export interface Group { key: string; name: string; locations: Location[] }

const keyOf = (l: Location) => digitsOnly(l.ein_tin) || l.location_id;
/** Groups with at least one open location, by name. */
export function groupsOf(locations: Location[]): Group[] {
  const by = new Map<string, Location[]>();
  for (const l of locations) by.set(keyOf(l), [...(by.get(keyOf(l)) ?? []), l]);
  return [...by].filter(([, ls]) => ls.some((l) => !isTerminated(l))).map(([key, ls]) => {
    const sorted = [...ls].sort((a, b) => Number(isTerminated(a)) - Number(isTerminated(b)));
    return { key, name: sorted[0].group_name.trim() || locationName(sorted[0]), locations: sorted };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
/** The location that holds the group's setup with this payer; the first open one when none does yet. */
const holder = (g: Group, payerId: string): Location => g.locations.find((l) => l.payer_setup?.[payerId]) ?? g.locations[0];

export interface SetupRow { key: string; group: Group; payer: Payer; home: Location; setup: PayerSetup; /** What is still open, once a provider is in network. */ gaps: string[]; inNetwork: boolean }

const settled = (s: SetupStatus) => s === 'Active' || s === 'Not Needed';
/** One line per group and payer it works with. */
export function setupRows(d: { locations: Location[]; enrollments: Enrollment[]; payers: Payer[] }): SetupRow[] {
  return groupsOf(d.locations).flatMap((group) => {
    const ids = new Set(group.locations.map((l) => l.location_id));
    const mine = d.enrollments.filter((e) => ids.has(e.location_id) && e.enrollment_action !== 'Termination');
    return d.payers.flatMap((payer) => {
      const home = holder(group, payer.payer_id);
      const saved = home.payer_setup?.[payer.payer_id];
      const here = mine.filter((e) => e.payer_id === payer.payer_id);
      if (!saved && !here.length) return [];
      const setup = { ...BLANK_SETUP, ...saved };
      const inNetwork = here.some(isInNetwork);
      const gaps = inNetwork && setup.contract !== 'Ended'
        ? [...(setup.contract === 'Signed' || setup.contract === 'Not Needed' ? [] : ['Contract']), ...LINKS.filter(([k]) => !settled(setup[k])).map(([, l]) => l)] : [];
      return [{ key: `${group.key}|${payer.payer_id}`, group, payer, home, setup, gaps, inNetwork }];
    });
  });
}

export async function saveSetup(locationId: string, payerId: string, setup: PayerSetup): Promise<void> {
  await db.transaction('rw', db.locations, db.audit_log, async () => {
    const l = await db.locations.get(locationId);
    if (l) await upsert('locations', { ...l, payer_setup: { ...l.payer_setup, [payerId]: setup } }, 'ui');
  });
}

/** The group's contract files with one payer, newest first. */
export async function setupFiles(g: Group, payerId: string): Promise<StoredFile[]> {
  const files = await db.doc_files.where('owner_id').anyOf(g.locations.map((l) => l.location_id)).toArray();
  return files.filter((f) => f.enrollment?.payer_id === payerId).sort((a, b) => b.added_at.localeCompare(a.added_at));
}
