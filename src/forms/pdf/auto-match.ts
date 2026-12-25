/** How a form's boxes are matched to data, and which of the matches the app made by itself. */
export interface Matches {
  /** Box (PDF field or column letter) → source key; '' = leave blank. */
  mapping: Record<string, string>;
  /** Matched by the app and not checked yet. */
  auto: string[];
  /** Set to blank by hand: never matched again. */
  left_blank: string[];
}

export const savedMatches = (t: { mapping: Record<string, string>; auto_matched?: string[]; left_blank?: string[] }): Matches => ({
  mapping: t.mapping, auto: t.auto_matched ?? [], left_blank: t.left_blank ?? [],
});
export const noMatches: Matches = { mapping: {}, auto: [], left_blank: [] };

/** Matches every blank box. What the user chose stays, also when the choice was to leave a box blank. */
export function autoMatch(m: Matches, suggest: (current: Record<string, string>) => Record<string, string>): Matches {
  const mapping = suggest(m.mapping);
  for (const k of m.left_blank) mapping[k] = '';
  const added = Object.keys(mapping).filter((k) => mapping[k] && !m.mapping[k]);
  return { ...m, mapping, auto: [...new Set([...m.auto, ...added])] };
}

/** A choice made by hand. */
export const setMatch = (m: Matches, box: string, key: string): Matches => ({
  mapping: { ...m.mapping, [box]: key },
  auto: m.auto.filter((k) => k !== box),
  left_blank: key ? m.left_blank.filter((k) => k !== box) : [...new Set([...m.left_blank, box])],
});

/** Forgets the app's own matches, for when the boxes themselves change. */
export const dropAuto = (m: Matches): Matches => ({ ...m, mapping: Object.fromEntries(Object.entries(m.mapping).filter(([k]) => !m.auto.includes(k))), auto: [] });
