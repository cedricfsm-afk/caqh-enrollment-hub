import type { Enrollment } from '../../core/model/types';

const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** `more` added to `have`, each name once whatever its capitals. */
export function addPlans(have: string[] | undefined, more: string[]): string[] {
  const out = [...(have ?? [])];
  const seen = new Set(out.map(key));
  for (const raw of more) {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    out.push(name);
  }
  return out;
}

/** What someone typed or pasted: names split by commas, semicolons or lines. */
export const readPlans = (typed: string): string[] => addPlans([], typed.split(/[,;\n]/));

/** Plans on other enrollments with this payer that this one lacks. `here` = only those at the same location. */
export function otherPlans(e: Enrollment, withPayer: Enrollment[]): { here: string[]; all: string[] } {
  const others = withPayer.filter((x) => x.payer_id === e.payer_id && !(x.provider_id === e.provider_id && x.location_id === e.location_id));
  const mine = new Set((e.plans ?? []).map(key));
  const from = (list: Enrollment[]) => addPlans([], list.flatMap((x) => x.plans ?? [])).filter((p) => !mine.has(key(p))).sort((a, b) => a.localeCompare(b));
  return { here: from(others.filter((x) => x.location_id === e.location_id)), all: from(others) };
}
