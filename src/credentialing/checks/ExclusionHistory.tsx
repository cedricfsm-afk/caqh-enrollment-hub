import { useState } from 'react';
import { fmtDate } from '../../core/model/dates';
import type { ExclusionCheck } from '../../core/model/types';
import { needsDecision } from './exclusions';
import { CardTitle } from '../../ui/topics';

const SHOWN = 4;
export const checkWords = (c: ExclusionCheck): string => (c.result === 'Clear' ? 'Clear, no match' : c.decision === 'Not the same person' ? 'Clear, match was someone else' : c.decision === 'Excluded' ? 'Excluded' : 'Match to look at');

/** Dated proof of each exclusion check. Hidden until the first one is run from Today. */
export function ExclusionHistory({ checks }: { checks: ExclusionCheck[] | undefined }) {
  const [all, setAll] = useState(false);
  const list = checks ?? [];
  if (!list.length) return null;
  return (
    <section className="card" aria-label="Exclusion checks">
      <CardTitle title="Exclusion checks" />
      <table>
        <thead><tr><th>Date</th><th>List</th><th>Result</th><th>File</th></tr></thead>
        <tbody>{(all ? list : list.slice(0, SHOWN)).map((c) => (
          <tr key={c.id}><td>{fmtDate(c.checked_on)}</td><td>{c.list}</td><td><span className={c.decision === 'Excluded' ? 'badge bad' : needsDecision(c) ? 'badge warn' : 'badge ok'}>{checkWords(c)}</span></td><td>{c.file_name}</td></tr>
        ))}</tbody>
      </table>
      {list.length > SHOWN && <button type="button" className="quiet" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </section>
  );
}
