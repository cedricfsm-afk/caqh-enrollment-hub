/** MISSING_DOC rolls up to WARN (design §8, Phase 3). */
export type Severity = 'BLOCKER' | 'WARN' | 'MISSING_DOC';
export type ReadinessStatus = 'READY' | 'WARN' | 'BLOCKED';

export interface Finding {
  severity: Severity;
  /** Stable rule id, e.g. `npi.individual.invalid`. Used to de-duplicate. */
  rule: string;
  message: string;
  fix: string;
}

export interface Readiness {
  status: ReadinessStatus;
  findings: Finding[];
}

const RANK: Record<ReadinessStatus, number> = { READY: 0, WARN: 1, BLOCKED: 2 };
const SEV_RANK: Record<Severity, number> = { BLOCKER: 0, WARN: 1, MISSING_DOC: 2 };

export function statusOf(findings: Finding[]): ReadinessStatus {
  if (findings.some((f) => f.severity === 'BLOCKER')) return 'BLOCKED';
  return findings.length ? 'WARN' : 'READY';
}

export const worst = (statuses: ReadinessStatus[]): ReadinessStatus | null =>
  statuses.length ? statuses.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : null;

/** Drops repeated rule ids (first one wins) and sorts blockers first. */
export function finalize(findings: Finding[]): Readiness {
  const seen = new Set<string>();
  const out = findings.filter((f) => (seen.has(f.rule) ? false : (seen.add(f.rule), true)));
  out.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
  return { status: statusOf(out), findings: out };
}
