import { useState, type FormEvent } from 'react';
import { normState } from '../../core/db/payers';
import { upsert } from '../../core/db/repo';
import { db } from '../../core/db/db';
import { followUpDays, recredMonths } from '../../credentialing/enrollments/lifecycle';
import { changeDays } from '../../credentialing/changes/rules';
import { directoryDays } from '../payers/directory';
import { DOC_TYPES, type Payer } from '../../core/model/types';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';

/** What this payer asks for, wherever it is: contact, renewal cycle, follow-up pace and documents. */
export function PayerSettings({ payer: p, onClose }: { payer: Payer; onClose: () => void }) {
  const start = {
    phone: p.phone ?? '', portal_url: p.portal_url ?? '', state: p.state ?? '', submission_channel: p.submission_channel ?? '', notes: p.notes ?? '',
    months: String(recredMonths(p)), days: String(followUpDays(p)), directory: String(directoryDays(p)), change: String(changeDays(p)), docs: p.required_docs ?? [],
  };
  const [f, setF] = useState(start);
  useUnsaved(JSON.stringify(f) !== JSON.stringify(start));
  const close = () => { if (confirmDiscard()) onClose(); };
  const set = (patch: Partial<typeof f>) => setF((c) => ({ ...c, ...patch }));
  const months = Number(f.months), days = Number(f.days), directory = f.directory.trim() ? Number(f.directory) : NaN;
  const change = Number(f.change);
  const badUrl = f.portal_url.trim() !== '' && !/^https?:\/\/\S+$/i.test(f.portal_url.trim());
  const badState = f.state.trim() !== '' && !normState(f.state);
  const bad = badUrl || badState || !Number.isInteger(months) || months < 1 || months > 120 || !Number.isInteger(days) || days < 1 || days > 365 || !Number.isInteger(directory) || directory < 0 || directory > 365 || !Number.isInteger(change) || change < 1 || change > 365;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (bad) return;
    const cur = await db.payers.get(p.payer_id);
    if (!cur) return;
    const next: Payer = {
      ...cur, phone: f.phone.trim(), portal_url: f.portal_url.trim(), state: normState(f.state), submission_channel: f.submission_channel.trim(), notes: f.notes.trim(),
      required_docs: f.docs,
    };
    if (months !== recredMonths(p)) next.recred_months = months;
    if (days !== followUpDays(p)) next.follow_up_days = days;
    if (directory !== directoryDays(p)) next.directory_days = directory;
    if (change !== changeDays(p)) next.change_days = change;
    await upsert('payers', next, 'ui');
    onClose();
  }
  return (
    <Modal label="Payer settings" onClose={close} onSubmit={(e) => void submit(e)}>
      <h2>{p.name} settings</h2>
      <p className="hint">These apply to every provider enrolled with this payer.</p>
      <div className="grid">
        <label>Provider services phone<input value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
        <label>Portal address<input value={f.portal_url} placeholder="https://" aria-invalid={badUrl || undefined} onChange={(e) => set({ portal_url: e.target.value })} /></label>
        <label>State (blank = any)<input value={f.state} maxLength={2} aria-invalid={badState || undefined} onChange={(e) => set({ state: e.target.value.toUpperCase() })} /></label>
        <label>How to submit<input value={f.submission_channel} onChange={(e) => set({ submission_channel: e.target.value })} /></label>
        <label>Months between renewals<input type="number" min={1} max={120} value={f.months} onChange={(e) => set({ months: e.target.value })} /></label>
        <label>Days before each follow-up<input type="number" min={1} max={365} value={f.days} onChange={(e) => set({ days: e.target.value })} /></label>
        <label>Days between directory checks (0 = never)<input type="number" min={0} max={365} value={f.directory} onChange={(e) => set({ directory: e.target.value })} /></label>
        {p.payer_id !== 'medicare' && <label>Days to report a change<input type="number" min={1} max={365} value={f.change} onChange={(e) => set({ change: e.target.value })} /></label>}
      </div>
      <label>Notes<input value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      <fieldset className="tick-list">
        <legend>Documents this payer requires</legend>
        <p className="hint">Added to the checks the app already runs. A missing one shows under Missing Docs.</p>
        {[...new Set([...DOC_TYPES, ...f.docs])].map((d) => (
          <label key={d} className="inline"><input type="checkbox" checked={f.docs.includes(d)}
            onChange={() => set({ docs: f.docs.includes(d) ? f.docs.filter((x) => x !== d) : [...f.docs, d] })} />{d}</label>
        ))}
      </fieldset>
      <div className="row-actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={bad}>Save</button>
      </div>
    </Modal>
  );
}
