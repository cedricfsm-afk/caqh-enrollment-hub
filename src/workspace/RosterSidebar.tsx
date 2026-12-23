import { useMemo, useState } from 'react';
import { fmtDate } from '../model/dates';
import { isTerminated, type Assignment, type Location, type Provider } from '../model/types';
import { ReadinessPill } from '../readiness/ReadinessPill';
import type { ReadinessStatus } from '../readiness/types';
import { missingCount } from './missing';
import { ChevronDown, ChevronRight, PlusIcon } from '../ui/icons';
import { Avatar } from '../ui/topics';

interface Props {
  providers: Provider[]; selectedId: string; onSelect: (id: string) => void; onAdd: () => void;
  /** Used to group providers under their Facility/Group locations. */
  locations?: Location[];
  assignments?: Assignment[];
  /** Worst readiness across each provider's enrollments. */
  readiness?: Map<string, ReadinessStatus>;
  duplicateCount?: number;
  onResolveDuplicates?: () => void;
}

const UNASSIGNED = '__unassigned__';
const locName = (l: Location) => l.service_location_name || l.group_name || 'Untitled location';

export function RosterSidebar({
  providers, selectedId, onSelect, onAdd, locations = [], assignments = [], readiness, duplicateCount = 0, onResolveDuplicates,
}: Props) {
  const [q, setQ] = useState('');
  const [showTerminated, setShowTerminated] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const terminatedCount = providers.filter(isTerminated).length;

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const shown = [...providers]
      .filter((p) => showTerminated || !isTerminated(p))
      .filter((p) => !needle || `${p.legal_last_name} ${p.legal_first_name}`.toLowerCase().includes(needle) || p.individual_npi.includes(needle))
      .sort((a, b) => a.legal_last_name.localeCompare(b.legal_last_name));
    const ids = new Set(shown.map((p) => p.provider_id));
    const byLoc = new Map<string, Set<string>>();
    for (const a of assignments) {
      if (!ids.has(a.provider_id)) continue;
      if (!byLoc.has(a.location_id)) byLoc.set(a.location_id, new Set());
      byLoc.get(a.location_id)!.add(a.provider_id);
    }
    const placed = new Set([...byLoc.values()].flatMap((s) => [...s]));
    const out = [...locations].sort((a, b) => locName(a).localeCompare(locName(b)))
      .map((l) => ({ id: l.location_id, name: locName(l), list: shown.filter((p) => byLoc.get(l.location_id)?.has(p.provider_id)) }))
      .filter((g) => g.list.length);
    const loose = shown.filter((p) => !placed.has(p.provider_id) || !locations.some((l) => byLoc.get(l.location_id)?.has(p.provider_id)));
    if (loose.length) out.push({ id: UNASSIGNED, name: 'No location assigned', list: loose });
    return out;
  }, [providers, locations, assignments, q, showTerminated]);

  const toggle = (id: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <nav className="sidebar" aria-label="Provider roster">
      <input type="search" aria-label="Search providers" placeholder="Search name or NPI" value={q} onChange={(e) => setQ(e.target.value)} />
      <button type="button" className="add" aria-label="+ Add Provider" onClick={onAdd}><PlusIcon /><span>Add Provider</span></button>
      {duplicateCount > 0 && (
        <button type="button" className="dup-banner" onClick={onResolveDuplicates}>
          {duplicateCount} possible {duplicateCount === 1 ? 'duplicate' : 'duplicates'}: Resolve
        </button>
      )}
      {terminatedCount > 0 && (
        <label className="inline hint"><input type="checkbox" checked={showTerminated} onChange={() => setShowTerminated((v) => !v)} />
          {' '}Show terminated ({terminatedCount})</label>
      )}
      {groups.map((g) => {
        const open = !collapsed.has(g.id);
        return (
          <section key={g.id} className="roster-group" aria-label={`${g.name} providers`}>
            <button type="button" className="group-head" aria-expanded={open} onClick={() => toggle(g.id)}>
              <span className="group-name">{open ? <ChevronDown /> : <ChevronRight />}<span>{g.name}</span></span><span className="badge" data-testid="group-count">{g.list.length}</span>
            </button>
            {open && (
              <ul>
                {g.list.map((p) => {
                  const n = missingCount(p);
                  const r = readiness?.get(p.provider_id);
                  const cls = ['row', p.provider_id === selectedId ? 'selected' : '', isTerminated(p) ? 'terminated' : ''].filter(Boolean).join(' ');
                  return (
                    <li key={p.provider_id}>
                      <button type="button" className={cls} aria-current={p.provider_id === selectedId} onClick={() => onSelect(p.provider_id)}>
                        <Avatar first={p.legal_first_name} last={p.legal_last_name} />
                        <span className="name">{[p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider'}</span>
                        <span className="sub">NPI {p.individual_npi || '—'} · Lic exp {p.primary_license_exp ? fmtDate(p.primary_license_exp) : '—'}</span>
                        <span className="row-badges">
                          {isTerminated(p) && <span className="badge bad">Terminated</span>}
                          {r && <ReadinessPill status={r} />}
                          {n > 0 && <span className="badge warn" data-testid="missing-badge">{n} missing</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {!providers.length && <p className="empty">No providers yet. Import CAQH PDFs or load sample data.</p>}
    </nav>
  );
}
