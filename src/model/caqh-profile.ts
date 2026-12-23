import type { CaqhEducation, CaqhProfile, Reference } from './types';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const eduKey = (e: CaqhEducation) => norm(e.school);
const refKey = (r: Reference) => norm(r.name);
const blank = (v: unknown) => v === '' || v === undefined || v === null;

function fill<T extends object>(to: T, from: T): T {
  const out = { ...to } as Record<string, unknown>;
  for (const [k, v] of Object.entries(from)) if (blank(out[k]) && !blank(v)) out[k] = v;
  return out as T;
}

/** `next` rows, blanks filled from the matching row; other rows of `cur` follow. */
function join<T extends object>(next: T[], cur: T[], key: (x: T) => string): T[] {
  const has = new Set(next.map(key));
  return [...next.map((x) => { const was = cur.find((c) => key(c) === key(x)); return was ? fill(x, was) : x; }), ...cur.filter((c) => !has.has(key(c)))];
}

/** Adds what `cur` has and `next` lacks. Where both have a value, `next` wins. */
function combine(next: CaqhProfile, cur: CaqhProfile, keep: (x: { manual?: boolean }) => boolean): CaqhProfile {
  const noHome = !next.home.address_1 && !next.home.city;
  return {
    ...next,
    email: next.email || cur.email, cell_phone: next.cell_phone || cur.cell_phone, home_phone: next.home_phone || cur.home_phone,
    home: noHome ? cur.home : next.home,
    education: join(next.education, cur.education.filter(keep), eduKey),
    references: join(next.references, cur.references.filter(keep), refKey),
    ...(next.training?.length || cur.training?.length ? { training: next.training?.length ? next.training : cur.training } : {}),
    disclosures: fill(next.disclosures, cur.disclosures),
    ...(next.disclosure_notes || cur.disclosure_notes ? { disclosure_notes: fill(next.disclosure_notes ?? {}, cur.disclosure_notes ?? {}) } : {}),
  };
}

/** A CAQH import replaces the last one, but never drops what was typed in here. */
export const keepTyped = (imported: CaqhProfile, current: CaqhProfile | undefined): CaqhProfile =>
  (current ? combine(imported, current, (x) => !!x.manual) : imported);

/** Two records of one person: the kept one, plus what only the other has. */
export const mergeProfiles = (keep: CaqhProfile | undefined, drop: CaqhProfile | undefined): CaqhProfile | undefined =>
  (keep && drop ? combine(keep, drop, () => true) : keep ?? drop);
