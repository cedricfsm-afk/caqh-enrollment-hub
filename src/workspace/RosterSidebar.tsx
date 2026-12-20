import { useMemo, useState } from 'react';
import { fmtDate } from '../model/dates';
import type { Provider } from '../model/types';
import { ReadinessPill } from '../readiness/ReadinessPill';
import type { ReadinessStatus } from '../readiness/types';
import { missingCount } from './missing';

interface Props {
  providers: Provider[]; selectedId: string; onSelect: (id: string) => void; onAdd: () => void;
  /** Worst readiness across each provider's enrollments. */
  readiness?: Map<string, ReadinessStatus>;
  duplicateCount?: number;
  onResolveDuplicates?: () => void;
}

export function RosterSidebar({ providers, selectedId, onSelect, onAdd, readiness, duplicateCount = 0, onResolveDuplicates }: Props) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const sorted = [...providers].sort((a, b) => a.legal_last_name.localeCompare(b.legal_last_name));
    if (!needle) return sorted;
    return sorted.filter((p) =>
      `${p.legal_last_name} ${p.legal_first_name}`.toLowerCase().includes(needle) || p.individual_npi.includes(needle));
  }, [providers, q]);

  return (
    <nav className="sidebar" aria-label="Provider roster">
      <input type="search" aria-label="Search providers" placeholder="Search name or NPI" value={q} onChange={(e) => setQ(e.target.value)} />
      <button type="button" className="add" onClick={onAdd}>+ Add Provider</button>
      {duplicateCount > 0 && (
        <button type="button" className="dup-banner" onClick={onResolveDuplicates}>
          {duplicateCount} possible {duplicateCount === 1 ? 'duplicate' : 'duplicates'}: Resolve
        </button>
      )}
      <ul>
        {shown.map((p) => {
          const n = missingCount(p);
          const r = readiness?.get(p.provider_id);
          return (
            <li key={p.provider_id}>
              <button type="button" className={p.provider_id === selectedId ? 'row selected' : 'row'} aria-current={p.provider_id === selectedId}
                onClick={() => onSelect(p.provider_id)}>
                <span className="name">{[p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider'}</span>
                <span className="sub">NPI {p.individual_npi || '—'} · Lic exp {p.primary_license_exp ? fmtDate(p.primary_license_exp) : '—'}</span>
                <span className="row-badges">
                  {r && <ReadinessPill status={r} />}
                  {n > 0 && <span className="badge warn" data-testid="missing-badge">{n} missing</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!providers.length && <p className="empty">No providers yet. Import CAQH PDFs or load sample data.</p>}
    </nav>
  );
}
