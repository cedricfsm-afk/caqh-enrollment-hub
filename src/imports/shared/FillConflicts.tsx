import { useState } from 'react';
import type { FillConflict } from '../caqh/caqh-fill';

/** Asks which already-filled fields CAQH may replace. Nothing is replaced unless ticked. */
export function FillConflicts({ conflicts, onApply, onKeep }: {
  conflicts: FillConflict[]; onApply: (fields: string[]) => void; onKeep: () => void;
}) {
  const [pick, setPick] = useState<Set<string>>(new Set());
  const toggle = (f: string, on: boolean) => setPick((s) => { const n = new Set(s); if (on) n.add(f); else n.delete(f); return n; });
  return (
    <div className="fill-conflicts" role="group" aria-label="Fields that already have a value">
      <p>These fields already have a different value. Tick the ones CAQH should replace:</p>
      <ul>
        {conflicts.map((c) => (
          <li key={c.field}>
            <label>
              <input type="checkbox" checked={pick.has(c.field)} onChange={(e) => toggle(c.field, e.target.checked)}
                aria-label={`Replace ${c.label}`} />
              {' '}<b>{c.label}</b>: <span className="old">{c.current}</span> → <span className="new">{c.incoming}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row-actions">
        <button type="button" onClick={onKeep}>Keep mine</button>
        <button type="button" disabled={!pick.size} onClick={() => onApply([...pick])}>Replace ticked</button>
      </div>
    </div>
  );
}
