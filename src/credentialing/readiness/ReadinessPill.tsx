import type { Finding, Readiness, ReadinessStatus } from './types';

const SEV_LABEL: Record<Finding['severity'], string> = { BLOCKER: 'Blocker', WARN: 'Warning', MISSING_DOC: 'Missing doc' };

/** Readiness as a small dot and a word. A button when `onClick` is given (opens the findings). */
export function ReadinessPill({ status, count, onClick, expanded }: {
  status: ReadinessStatus; count?: number; onClick?: () => void; expanded?: boolean;
}) {
  const cls = `pill pill-${status.toLowerCase()}`;
  const text = count ? `${status} · ${count}` : status;
  if (!onClick) return <span className={cls} data-testid="readiness-pill" title={`Readiness: ${status}. ProviderKeep’s own checks; the payer decides`}>{text[0] + text.slice(1).toLowerCase()}</span>;
  return (
    <button type="button" className={cls} data-testid="readiness-pill" aria-expanded={expanded}
      aria-label={`Readiness ${status}${count ? `, ${count} issues` : ''}. Show details`} onClick={onClick}>{text}</button>
  );
}

export function FindingsList({ readiness, title }: { readiness: Readiness; title: string }) {
  if (!readiness.findings.length) return <p className="findings-ok">No issues found by ProviderKeep’s checks. Check with the payer for anything else it needs.</p>;
  return (
    <ul className="findings" aria-label={title}>
      {readiness.findings.map((f) => (
        <li key={f.rule} className={`finding sev-${f.severity.toLowerCase()}`}>
          <span className="sev">{SEV_LABEL[f.severity]}</span>
          <span className="msg">{f.message}</span>
          <span className="fix">Fix: {f.fix}</span>
        </li>
      ))}
    </ul>
  );
}
