import { norm } from '../enroll-import/columns';
import { mergeLocation, newLocation, type LocationPatch } from '../location-import/plan';
import { digitsOnly } from '../model/ssn';
import { isTerminated, type Location } from '../model/types';
import { readState } from '../payer-import/plan';
import { locationLabel } from '../provider-import/plan';
import type { FillConflict } from '../workspace/caqh-fill';
import { locationFieldLabel } from '../workspace/fields';
import type { W9Values } from './read';

/** What the address on the W-9 is for. The form does not say. */
export type W9Address = 'mail' | 'billing' | 'service' | 'none';
/** One W-9 on the check screen. Every value can be corrected there. */
export interface W9Card {
  file: string;
  values: W9Values;
  /** What the reader could not make out. */
  notes: string[];
  address: W9Address;
  /** 'new', 'all' (every facility with this Tax ID), a location id, 'skip', or '' while the user still has to pick. */
  target: string;
  /** The W-9 also wins where both have a value. */
  replace: boolean;
}
export interface W9Plan {
  /** Facilities this W-9 belongs to, by Tax ID or by name. */
  matches: Location[];
  notes: string[];
  errors: string[];
  conflicts: Array<FillConflict & { where: string }>;
  /** The records to write. A new one has no id yet. */
  writes: Location[];
  /** Labels of the boxes that get a value on facilities already in the app. */
  filled: string[];
  saves: boolean;
}

/** `clash`: the same legal name with another Tax ID. */
function matchW9(v: W9Values, locations: Location[]): { matches: Location[]; clash?: Location } {
  const active = locations.filter((l) => !isTerminated(l));
  const ein = digitsOnly(v.ein);
  const byEin = ein ? active.filter((l) => digitsOnly(l.ein_tin) === ein) : [];
  if (byEin.length) return { matches: byEin };
  const named = norm(v.name) ? active.filter((l) => norm(l.group_name) === norm(v.name)) : [];
  const clash = ein ? named.find((l) => digitsOnly(l.ein_tin)) : undefined;
  return clash ? { matches: [], clash } : { matches: named };
}

/** The first guess for each file that was read. */
export function startW9s(files: Array<{ file: string; values: W9Values; notes: string[] }>, locations: Location[]): W9Card[] {
  const cards: W9Card[] = [];
  for (const { file, values, notes } of files) {
    const { matches, clash } = matchW9(values, locations);
    const twin = cards.find((c) => c.target === 'new' && (values.ein && c.values.ein ? c.values.ein === values.ein : !!norm(values.name) && norm(c.values.name) === norm(values.name)));
    const target = matches.length > 1 ? 'all' : matches[0]?.location_id ?? (clash ? '' : twin ? 'skip' : 'new');
    cards.push({
      file, values, address: 'mail', target, replace: false,
      notes: twin && target === 'skip' ? [...notes, `Same group as ${twin.file}, so this one is skipped.`] : notes,
    });
  }
  return cards;
}

function patchOf({ values: v, address }: W9Card, state: string): LocationPatch {
  const [line1, ...suite] = v.street.split(',').map((s) => s.trim()).filter(Boolean);
  const street = v.street.trim(), city = v.city.trim(), zip = v.zip.trim();
  const p: LocationPatch = {
    group_name: v.name.trim(), dba_name: v.dba.trim(), tax_classification: v.tax_class.trim(), ein_tin: digitsOnly(v.ein),
    ...(street && address === 'mail' ? { correspondence_address_1: street, correspondence_city: city, correspondence_state: state, correspondence_zip: zip } : {}),
    ...(street && address === 'billing' ? {
      billing_address_1: street, billing_city: city, billing_state: state, billing_zip: zip,
      payto_address_1: street, payto_city: city, payto_state: state, payto_zip: zip,
    } : {}),
    ...(street && address === 'service' ? { service_address_1: line1, service_address_2: suite.join(', '), service_city: city, service_state: state, service_zip: zip } : {}),
  };
  for (const k of Object.keys(p) as Array<keyof LocationPatch>) if (!p[k]) delete p[k];
  return p;
}

/** What saving would do, card by card. A later W-9 adds to what an earlier one wrote. */
export function planW9s(cards: W9Card[], locations: Location[]): W9Plan[] {
  const now = new Map(locations.map((l) => [l.location_id, l]));
  return cards.map((card) => {
    const { values: v, target } = card;
    const { matches, clash } = matchW9(v, locations);
    const plan: W9Plan = { matches, notes: [], errors: [], conflicts: [], writes: [], filled: [], saves: false };
    if (target === 'skip') return plan;
    if (clash && target !== clash.location_id) plan.notes.push(`${locationLabel(clash)} has the same legal name and another Tax ID.`);
    const state = v.state.trim() ? readState(v.state) : '';
    const ein = v.ein.trim();
    // An SSN typed in by hand stays out too.
    if (/^\d{3}-\d{2}-\d{4}$/.test(ein)) plan.errors.push('This Tax ID is written like an SSN. Leave it blank.');
    else if (ein && digitsOnly(ein).length !== 9) plan.errors.push('A Tax ID has 9 digits.');
    if (state === null) plan.errors.push(`"${v.state}" is not a state.`);
    if (target === 'new' && !v.name.trim() && !v.dba.trim()) plan.errors.push('Type the legal name or the business name.');
    const goesTo = target === 'all' ? matches : locations.filter((l) => l.location_id === target);
    if (target === 'all' && !matches.length) plan.errors.push('No facility has this Tax ID or name now. Pick where to save it.');
    if (goesTo.length > 1 && card.address === 'service') plan.errors.push('Several facilities cannot share one service address. Pick one facility, or another use for the address.');
    if (plan.errors.length) return plan;

    const patch = patchOf(card, state ?? '');
    if (target === 'new') plan.writes.push(newLocation(patch));
    for (const { location_id } of goesTo) {
      const l = now.get(location_id)!;
      const m = mergeLocation(l, patch, card.replace);
      // Compared with "keep mine", so the choice stays on screen after "Use the W-9" is picked.
      const differs = card.replace ? mergeLocation(l, patch, false).conflicts : m.conflicts;
      plan.conflicts.push(...differs.map((c) => ({ ...c, where: goesTo.length > 1 ? locationLabel(l) : '' })));
      if (!m.filled.length) continue;
      now.set(location_id, m.location);
      plan.writes.push(m.location);
      plan.filled.push(...m.filled.map(locationFieldLabel));
    }
    plan.filled = [...new Set(plan.filled)];
    plan.saves = plan.writes.length > 0;
    return plan;
  });
}
