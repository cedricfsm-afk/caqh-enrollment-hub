import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import type { Snapshot } from '../../core/db/snapshot';
import { fmtDate, todayIso } from '../../core/model/dates';
import { CONTRACT_STATUSES, SETUP_STATUSES, type ContractStatus, type PayerSetup, type SetupStatus } from '../../core/model/types';
import { BLANK_SETUP, CONTRACT_FILE, FEE_FILE, LINKS, groupsOf, saveSetup, setupFiles, setupRows, type Group, type SetupRow } from '../../credentialing/contracts/setup';
import { DocFiles } from '../../credentialing/documents/DocFiles';
import { DateInput } from '../../ui/DateInput';
import { Modal } from '../../ui/Modal';
import { PlusIcon } from '../../ui/icons';
import { useRemembered } from '../../ui/remember';
import { EmptyState } from '../../ui/topics';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';

const DOT = (s: ContractStatus | SetupStatus, gap: boolean) =>
  (s === 'Signed' || s === 'Active' ? 'badge ok' : s === 'Ended' ? 'badge bad' : s === 'Not Needed' ? 'badge' : gap ? 'badge warn' : s ? 'badge info' : 'badge');
const LONG = { eft: 'EFT, payments by bank transfer', era: 'ERA, payment details by file', edi: 'EDI, claims by file' };

function SetupDialog({ group, payer, home, setup, onClose }: Pick<SetupRow, 'group' | 'payer' | 'home' | 'setup'> & { onClose: () => void }) {
  const [f, setF] = useState<PayerSetup>(setup);
  const [problem, setProblem] = useState('');
  const files = useLiveQuery(() => setupFiles(group, payer.payer_id), [group.key, payer.payer_id]) ?? [];
  useUnsaved(JSON.stringify(f) !== JSON.stringify(setup));
  const set = (p: Partial<PayerSetup>) => setF((c) => ({ ...c, ...p }));
  const close = () => { if (confirmDiscard()) onClose(); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void saveSetup(home.location_id, payer.payer_id, { ...f, fee_schedule: f.fee_schedule.trim(), claims_id: f.claims_id.trim(), notes: f.notes.trim() }).then(onClose);
  };
  const owner = { owner_type: 'location' as const, owner_id: home.location_id, enrollment: { location_id: home.location_id, payer_id: payer.payer_id } };
  return (
    <Modal label="Contract and payment setup" onClose={close} onSubmit={submit} className="setup-dialog">
      <h2>{payer.name}</h2>
      <p className="hint">{group.name}{group.locations.length > 1 && `, all ${group.locations.length} locations under this Tax ID`}</p>
      <h3 className="detail-head">Contract</h3>
      <div className="grid beside">
        <label>Status<select value={f.contract} onChange={(e) => set({ contract: e.target.value as ContractStatus })}><option value="">Not started</option>{CONTRACT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Starts<DateInput value={f.effective} onChange={(v) => set({ effective: v })} /></label>
        <label>Renews or ends<DateInput value={f.renewal} onChange={(v) => set({ renewal: v })} /></label>
        <label>Fee schedule<input value={f.fee_schedule} placeholder="e.g. 110% of Medicare 2026" onChange={(e) => set({ fee_schedule: e.target.value })} /></label>
      </div>
      <p className="hint">The renewal date shows in Expirations, and on Today 90 days ahead.</p>
      <div className="letter-row"><span>Contract file</span><DocFiles owner={owner} doc={CONTRACT_FILE} files={files.filter((x) => x.doc_type === CONTRACT_FILE)} onProblem={setProblem} /></div>
      <div className="letter-row"><span>Fee schedule file</span><DocFiles owner={owner} doc={FEE_FILE} files={files.filter((x) => x.doc_type === FEE_FILE)} onProblem={setProblem} /></div>
      {problem && <p role="alert" className="error">{problem}</p>}
      <h3 className="detail-head">Payments and claims</h3>
      <div className="grid beside setup-links">
        {LINKS.map(([k]) => (
          <label key={k}>{LONG[k]}<select value={f[k]} onChange={(e) => set({ [k]: e.target.value as SetupStatus })}><option value="">Not started</option>{SETUP_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
        ))}
        <label>Payer ID for claims<input value={f.claims_id} onChange={(e) => set({ claims_id: e.target.value })} /></label>
      </div>
      <label>Notes<input value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      <div className="row-actions"><button type="button" onClick={close}>Cancel</button><button type="submit" className="primary">Save</button></div>
    </Modal>
  );
}

/** Picks a group and payer that no provider is enrolled with yet. */
function AddSetup({ data, rows, onPick, onClose }: { data: Snapshot; rows: SetupRow[]; onPick: (r: Pick<SetupRow, 'group' | 'payer' | 'home' | 'setup'>) => void; onClose: () => void }) {
  const groups = useMemo(() => groupsOf(data.locations), [data]);
  const [key, setKey] = useState(groups[0]?.key ?? '');
  const [payerId, setPayer] = useState('');
  const group: Group | undefined = groups.find((g) => g.key === key);
  const payers = data.payers.filter((p) => !rows.some((r) => r.group.key === key && r.payer.payer_id === p.payer_id)).sort((a, b) => a.name.localeCompare(b.name));
  const payer = payers.find((p) => p.payer_id === payerId);
  return (
    <Modal label="Add a contract" onClose={onClose} onSubmit={(e) => { e.preventDefault(); if (group && payer) onPick({ group, payer, home: group.locations[0], setup: BLANK_SETUP }); }}>
      <h2>Add a contract</h2>
      <p className="hint">Payers your providers are enrolled with are already on the list. Add one here to start on a contract first.</p>
      <div className="grid beside">
        <label>Group<select value={key} onChange={(e) => { setKey(e.target.value); setPayer(''); }}>{groups.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}</select></label>
        <label>Payer<select value={payerId} onChange={(e) => setPayer(e.target.value)}><option value="">Choose…</option>{payers.map((p) => <option key={p.payer_id} value={p.payer_id}>{p.name}</option>)}</select></label>
      </div>
      <div className="row-actions"><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={!payer}>Continue</button></div>
    </Modal>
  );
}

/** What each group has signed and connected with each payer. */
export function Contracts({ data }: { data: Snapshot }) {
  const today = todayIso();
  const all = useMemo(() => setupRows(data), [data]);
  const groups = useMemo(() => groupsOf(data.locations), [data]);
  const [group, setGroup] = useRemembered('contracts.group', '');
  const [missing, setMissing] = useRemembered('contracts.missing', false);
  const [q, setQ] = useRemembered('contracts.q', '');
  const [open, setOpen] = useState<Pick<SetupRow, 'group' | 'payer' | 'home' | 'setup'> | null>(null);
  const [adding, setAdding] = useState(false);
  if (!groups.length) return <EmptyState icon="card" title="Add a facility first">Contracts and payment setup belong to a group. Add one in Facility Info.</EmptyState>;
  const at = groups.some((g) => g.key === group) ? group : '';
  const needle = q.trim().toLowerCase();
  const base = all.filter((r) => (!at || r.group.key === at) && (!needle || `${r.payer.name} ${r.group.name}`.toLowerCase().includes(needle)));
  const rows = base.filter((r) => !missing || r.gaps.length);
  const link = (r: SetupRow, k: 'eft' | 'era' | 'edi', name: string) => <span className={DOT(r.setup[k], r.gaps.includes(name))}>{r.setup[k] || 'Not started'}</span>;
  return (
    <>
      <div className="exp-filters">
        {groups.length > 1 && <label>Group<select value={at} onChange={(e) => setGroup(e.target.value)}><option value="">All</option>{groups.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}</select></label>}
        <label>Search<input type="search" value={q} placeholder="Payer or group" onChange={(e) => setQ(e.target.value)} /></label>
        <label className="inline"><input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} /> Only what is missing ({base.filter((r) => r.gaps.length).length})</label>
        <button type="button" onClick={() => setAdding(true)}><PlusIcon />Add a contract</button>
      </div>
      {rows.length ? (
        <table className="contracts-table" aria-label="Contracts and payment setup">
          <thead><tr><th>Payer</th><th>Contract</th><th>Renews or ends</th><th>EFT</th><th>ERA</th><th>EDI</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.payer.name}<span className="sub">{r.group.name}</span></th>
              <td><span className={DOT(r.setup.contract, r.gaps.includes('Contract'))}>{r.setup.contract || 'Not started'}</span>{(r.setup.effective || r.setup.fee_schedule) && <span className="sub">{[r.setup.effective && `From ${fmtDate(r.setup.effective)}`, r.setup.fee_schedule].filter(Boolean).join(', ')}</span>}</td>
              <td>{r.setup.renewal && <span className={r.setup.renewal < today && r.setup.contract !== 'Ended' ? 'late' : ''}>{fmtDate(r.setup.renewal)}</span>}</td>
              <td>{link(r, 'eft', 'EFT')}</td><td>{link(r, 'era', 'ERA')}</td><td>{link(r, 'edi', 'EDI')}</td>
              <td className="cell-end"><button type="button" aria-label={`Edit setup with ${r.payer.name}, ${r.group.name}`} onClick={() => setOpen(r)}>Edit</button></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="empty">{all.length ? 'Nothing matches these filters.' : 'No payers yet. Enroll a provider, or add a contract.'}</p>}
      <p className="hint">“Missing” counts payers where a provider is already in network. EFT pays you by bank transfer, ERA sends the payment details, EDI takes your claims.</p>
      {adding && <AddSetup data={data} rows={all} onClose={() => setAdding(false)} onPick={(r) => { setAdding(false); setOpen(r); }} />}
      {open && <SetupDialog {...open} onClose={() => setOpen(null)} />}
    </>
  );
}
