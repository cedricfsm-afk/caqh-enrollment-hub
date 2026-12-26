import { providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { useUsername } from '../../core/db/username';
import { db } from '../../core/db/db';
import { attachFile, fileProblem } from '../documents/store';
import { fmtDate, todayIso } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import type { Provider, StoredFile, Verification } from '../../core/model/types';
import { FilePreview } from '../documents/FilePreview';
import { DateInput } from '../../ui/DateInput';
import { downloadBytes } from '../../ui/download';
import { ExternalIcon } from '../../ui/icons';
import { Modal } from '../../ui/Modal';
import { CardTitle } from '../../ui/topics';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { loadFreshDays, patchChecks, saveFreshDays } from './store';
import { FRESH_DAYS, checkState, latestCheck, logBlocks, sortChecks, verifyItems, type CheckState, type VerifyItem } from './items';

const DOT: Record<CheckState, string> = { none: 'badge', fresh: 'badge ok', old: 'badge warn', problem: 'badge bad' };
export const PROOF = 'Verification Proof';


function LogCheck({ provider: p, items, first, onClose }: { provider: Provider; items: VerifyItem[]; first: string; onClose: () => void }) {
  const username = useUsername() ?? '';
  const today = todayIso();
  const sourceFor = (id: string) => latestCheck(p, id)?.source ?? items.find((i) => i.id === id)?.source ?? '';
  const [item, setItem] = useState(first);
  const [date, setDate] = useState(today);
  const [source, setSource] = useState(sourceFor(first));
  const [by, setBy] = useState<string | null>(null);
  const [result, setResult] = useState<Verification['result']>('Verified');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useUnsaved(!!note || !!file || result !== 'Verified' || date !== today);
  const picked = items.find((i) => i.id === item)!;
  const late = date > today;
  const close = () => { if (confirmDiscard()) onClose(); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!date || late || !source.trim() || busy) return;
    setBusy(true);
    try {
      const proof = file ? await attachFile({ owner_type: 'provider', owner_id: p.provider_id }, PROOF, file.name, new Uint8Array(await file.arrayBuffer())) : null;
      const entry: Verification = { id: newId(), item, label: picked.label, source: source.trim(), verified_on: date, result, by: (by ?? username).trim(), note: note.trim(), ...(proof ? { file_id: proof.file_id } : {}) };
      await patchChecks(p.provider_id, (l) => [entry, ...l]);
      onClose();
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
      setBusy(false);
    }
  }
  return (
    <Modal label="Log a check" onClose={close} onSubmit={(e) => void submit(e)}>
      <h2>Log a check</h2>
      <p className="hint">{providerName(p)}. Look it up at the source first, then write down what you found.</p>
      <div className="grid beside">
        <label>What<select value={item} onChange={(e) => { setItem(e.target.value); setSource(sourceFor(e.target.value)); }}>{items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</select></label>
        <label>Source<input value={source} required onChange={(e) => setSource(e.target.value)} /></label>
        <label>Date checked<DateInput value={date} onChange={setDate} /></label>
        <label>Result<select value={result} onChange={(e) => setResult(e.target.value as Verification['result'])}><option>Verified</option><option>Problem found</option></select></label>
        <label>Checked by<input value={by ?? username} onChange={(e) => setBy(e.target.value)} /></label>
      </div>
      <label>Note<input value={note} placeholder="e.g. Active, no board action" onChange={(e) => setNote(e.target.value)} /></label>
      <label>Proof (optional)<input type="file" aria-label="Proof file" onChange={(e) => { const f = e.target.files?.[0] ?? null; const bad = f ? fileProblem(f) : ''; setError(bad); setFile(bad ? null : f); }} /></label>
      {late && <p className="warning" role="alert">The date is in the future.</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      <div className="row-actions">
        {picked.url && <a className="npi-lookup" href={picked.url} target="_blank" rel="noopener noreferrer" title="Opens in a new tab. Nothing is sent from this app.">Open the lookup page <ExternalIcon /></a>}
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!date || late || !source.trim() || busy}>Save check</button>
      </div>
    </Modal>
  );
}

/** Proof that licenses and other credentials were checked with whoever issued them, and when. */
export function VerificationCard({ provider: p }: { provider: Provider }) {
  const today = todayIso();
  const items = verifyItems(p);
  const checks = sortChecks(p.verifications ?? []);
  const freshDays = useLiveQuery(loadFreshDays, []) ?? FRESH_DAYS;
  const [logging, setLogging] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [open, setOpen] = useState<StoredFile | null>(null);
  const [msg, setMsg] = useState('');
  const see = async (id: string) => {
    const f = await db.doc_files.get(id);
    if (f) setOpen(f); else setMsg('That file was removed. The Audit Log may still bring it back.');
  };
  const save = async () => {
    const { blockPdf } = await import('../../files/block-pdf');
    const name = `verification-log-${`${p.legal_last_name}-${p.legal_first_name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'provider'}-${today}.pdf`;
    downloadBytes(await blockPdf('Verification log', logBlocks(p, providerName(p), today), { size: 10, margin: 40, widths: [13, 26, 22, 13, 14, 22], pageNumbers: true }), name, 'application/pdf');
    setMsg(`Saved ${name}.`);
  };
  return (
    <section className="card verify-card" aria-label="Verification log">
      <CardTitle title="Verification log" />
      <p className="hint">Proof that each item was checked with whoever issued it. <label className="inline fresh-days">Ask again after <input key={freshDays} type="number" min={1} max={999} defaultValue={freshDays} aria-label="Days a check stays good"
        onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 999) { if (n !== freshDays) void saveFreshDays(n); } else e.target.value = String(freshDays); }} /> days, for every provider.</label> Many health plans accept {FRESH_DAYS}.</p>
      <table aria-label="What to verify">
        <thead><tr><th>What</th><th>Last check</th><th>Source</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{items.map((i) => {
          const last = latestCheck(p, i.id);
          const s = checkState(last, today, freshDays);
          return (
            <tr key={i.id}>
              <th scope="row">{i.label}</th>
              <td><span className={DOT[s.state]}>{s.text}</span>{last && <span className="sub">{fmtDate(last.verified_on)}{last.by && `, ${last.by}`}</span>}</td>
              <td>{last?.source ?? <span className="muted">{i.source}</span>}</td>
              <td className="cell-end"><button type="button" aria-label={`Log check for ${i.label}`} onClick={() => setLogging(i.id)}>Log check</button></td>
            </tr>
          );
        })}</tbody>
      </table>
      <div className="row-actions start">
        <button type="button" disabled={!checks.length} onClick={() => void save()}>Download log (PDF)</button>
        {checks.length > 0 && <button type="button" className="quiet" aria-expanded={history} onClick={() => setHistory((v) => !v)}>{history ? 'Hide every check' : `Show every check (${checks.length})`}</button>}
        {msg && <span className="hint" role="status">{msg}</span>}
      </div>
      {history && checks.length > 0 && (
        <table className="verify-all" aria-label="Every check">
          <thead><tr><th>Date</th><th>What</th><th>Source</th><th>Result</th><th>By</th><th>Note</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{checks.map((c) => (
            <tr key={c.id}>
              <td>{fmtDate(c.verified_on)}</td><td>{c.label}</td><td>{c.source}</td><td>{c.result}</td><td>{c.by}</td><td>{c.note}</td>
              <td className="cell-end">{c.file_id && <button type="button" className="quiet" aria-label={`Open proof for ${c.label}`} onClick={() => void see(c.file_id!)}>Proof</button>}
                <button type="button" className="quiet" aria-label={`Remove check of ${c.label} on ${fmtDate(c.verified_on)}`} title="The Audit Log keeps a copy" onClick={() => void patchChecks(p.provider_id, (l) => l.filter((x) => x.id !== c.id))}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {logging && <LogCheck provider={p} items={items} first={logging} onClose={() => setLogging(null)} />}
      {open && <FilePreview file={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
