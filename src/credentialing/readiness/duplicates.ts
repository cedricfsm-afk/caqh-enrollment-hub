import type { Provider } from '../../core/model/types';
import type { Finding } from './types';

export type DuplicateKind = 'exact' | 'near';

export interface DuplicatePair {
  /** Sorted `idA|idB`, stable across renders. */
  key: string;
  a: Provider;
  b: Provider;
  kind: DuplicateKind;
  reasons: string[];
}

/** Lowercase letters only; drops a SAMPLE- test prefix and suffixes like Jr/III. */
export const normName = (s: string): string =>
  s.toLowerCase().replace(/^sample-/, '').replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z]/g, '');

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = identical, 0 = nothing alike. */
export const similarity = (a: string, b: string): number =>
  !a && !b ? 1 : 1 - levenshtein(a, b) / Math.max(a.length, b.length);

/**
 * Near-duplicate name threshold (design §10 asks us to document it):
 * - full name ("last first") similarity ≥ 0.85, which allows about one typo per 7 letters, or
 * - same last name and same first initial (catches "Bob" vs "Robert" only when the initial matches).
 */
export const NAME_SIMILARITY = 0.85;
export function similarNames(a: Provider, b: Provider): boolean {
  const la = normName(a.legal_last_name), lb = normName(b.legal_last_name);
  const fa = normName(a.legal_first_name), fb = normName(b.legal_first_name);
  if (!la || !lb) return false;
  if (similarity(`${la}${fa}`, `${lb}${fb}`) >= NAME_SIMILARITY) return true;
  return la === lb && !!fa && fa[0] === fb[0];
}

const t = (s: string) => s.trim();
const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

export function findDuplicates(providers: Provider[]): DuplicatePair[] {
  const out: DuplicatePair[] = [];
  for (let i = 0; i < providers.length; i++) {
    for (let j = i + 1; j < providers.length; j++) {
      const a = providers[i], b = providers[j];
      const exact: string[] = [];
      if (t(a.individual_npi) && t(a.individual_npi) === t(b.individual_npi)) exact.push(`Same NPI ${t(a.individual_npi)}`);
      if (t(a.caqh_id) && t(a.caqh_id) === t(b.caqh_id)) exact.push(`Same CAQH ID ${t(a.caqh_id)}`);
      const near: string[] = [];
      if (t(a.dob) && a.dob === b.dob && similarNames(a, b)) near.push('Same date of birth and similar name');
      if (t(a.primary_license_number) && t(a.primary_license_number).toUpperCase() === t(b.primary_license_number).toUpperCase()
        && t(a.primary_license_state).toUpperCase() === t(b.primary_license_state).toUpperCase()) {
        near.push(`Same license ${t(a.primary_license_state)} ${t(a.primary_license_number)}`);
      }
      if (!exact.length && !near.length) continue;
      out.push({
        key: pairKey(a.provider_id, b.provider_id), a, b,
        kind: exact.length ? 'exact' : 'near', reasons: [...exact, ...near],
      });
    }
  }
  return out;
}

const label = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';

/** Findings for one provider. Near pairs the user marked "Not a duplicate" are skipped; exact pairs never are. */
export function duplicateFindings(providerId: string, pairs: DuplicatePair[], ignored: ReadonlySet<string> = new Set()): Finding[] {
  const out: Finding[] = [];
  for (const d of pairs) {
    if (d.a.provider_id !== providerId && d.b.provider_id !== providerId) continue;
    const other = d.a.provider_id === providerId ? d.b : d.a;
    if (d.kind === 'exact') {
      out.push({ severity: 'BLOCKER', rule: `dup.exact.${d.key}`, message: `Duplicate of ${label(other)}: ${d.reasons.join('; ')}.`, fix: 'Open Resolve Duplicates and merge the two records.' });
    } else if (!ignored.has(d.key)) {
      out.push({ severity: 'WARN', rule: `dup.near.${d.key}`, message: `Possible duplicate of ${label(other)}: ${d.reasons.join('; ')}.`, fix: 'Open Resolve Duplicates to merge, or mark as not a duplicate.' });
    }
  }
  return out;
}
