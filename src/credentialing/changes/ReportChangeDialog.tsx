import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { loadSnapshot } from '../../core/db/snapshot';
import { todayIso } from '../../core/model/dates';
import { newId } from '../../core/model/id';
import { locationName, providerName } from '../../core/model/names';
import { isTerminated } from '../../core/model/types';
import { DateInput } from '../../ui/DateInput';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { CHANGE_KINDS, kindOf, whoToTell, type Subject } from './rules';
import { addChange } from './store';

/** Lists who must hear about a change and by when, then keeps it on Today until everyone is told. */
export function ReportChangeDialog({ start, saved, onClose }: {
  start?: { location_id: string; kind: string; what: string };
  /** Opened by an edit that is already saved. */
  saved?: boolean;
  onClose: () => void;
}) {
  const data = useLiveQuery(loadSnapshot, []);
  const today = todayIso();
  const [who, setWho] = useState(start ? `l|${start.location_id}` : '');
  const [kindId, setKind] = useState(start?.kind ?? '');
  const [what, setWhat] = useState(start?.what ?? '');
  const [day, setDay] = useState(today);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useUnsaved(!saved && (!!what || !!who));
  const close = () => { if (saved || confirmDiscard()) onClose(); };
  const subject = useMemo((): Subject | null => {
    const id = who.slice(2);
    const location = who.startsWith('l|') ? data?.locations.find((l) => l.location_id === id) : undefined;
    const provider = who.startsWith('p|') ? data?.providers.find((p) => p.provider_id === id) : undefined;
    return location ? { location } : provider ? { provider } : null;
  }, [data, who]);
  if (!data) return null;
  const kinds = CHANGE_KINDS.filter((k) => !subject || k.of === 'both' || k.of === (subject.location ? 'location' : 'provider'));
  const kind = kinds.some((k) => k.id === kindId) ? kindId : '';
  const list = subject && kind && day ? whoToTell(subject, kind, day, data).map((n) => ({ ...n, due: dates[n.id] ?? n.due })) : [];
  const picked = list.filter((n) => !off.includes(n.id) && n.due);
  const medicare = list.some((n) => n.id === 'medicare');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject || !kind || !day || !picked.length || busy) return;
    setBusy(true);
    await addChange({ provider_id: subject.provider?.provider_id ?? null, location_id: subject.location?.location_id ?? null },
      { id: newId(), kind, what: what.trim() || kindOf(kind).label, happened_on: day, notices: picked });
    onClose();
  };
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return (
    <Modal label="Report a change" onClose={close} className="wide change-dialog" onSubmit={(e) => void submit(e)}>
      <h2>{saved ? 'Saved. Who needs to know?' : 'Report a change'}</h2>
      <p className="hint">{saved ? 'These payers have the old details on file.' : 'Pick what changed to see who has the old details on file.'} Tracking puts it on Today until everyone is told. Nothing is sent from here.</p>
      <div className="grid beside">
        {!saved && (
          <label>For<select value={who} required onChange={(e) => { setWho(e.target.value); setDates({}); setOff([]); }}>
            <option value="">Choose…</option>
            <optgroup label="Facilities">{data.locations.map((l) => ({ id: l.location_id, name: locationName(l) })).sort(byName).map((l) => <option key={l.id} value={`l|${l.id}`}>{l.name}</option>)}</optgroup>
            <optgroup label="Providers">{data.providers.filter((p) => !isTerminated(p)).map((p) => ({ id: p.provider_id, name: providerName(p) })).sort(byName).map((p) => <option key={p.id} value={`p|${p.id}`}>{p.name}</option>)}</optgroup>
          </select></label>
        )}
        <label>Change<select value={kind} required onChange={(e) => { setKind(e.target.value); setDates({}); }}><option value="">Choose…</option>{kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label>Date it changed<DateInput value={day} onChange={(v) => { setDay(v); setDates({}); }} /></label>
      </div>
      <label>Details<textarea rows={2} value={what} placeholder="e.g. Moved from 12 Main St to 40 Oak Ave" onChange={(e) => setWhat(e.target.value)} /></label>
      {list.length > 0 && (
        <table aria-label="Who to tell">
          <thead><tr><th>Tell</th><th>By</th></tr></thead>
          <tbody>{list.map((n) => (
            <tr key={n.id}>
              <td><label className="inline"><input type="checkbox" checked={!off.includes(n.id)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== n.id) : [...o, n.id]))} />{n.name}</label></td>
              <td><DateInput value={n.due} aria-label={`Tell ${n.name} by`} onChange={(v) => setDates((d) => ({ ...d, [n.id]: v }))} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {subject && kind && !list.length && <p className="empty">No payer has this on file yet, so there is nobody to tell.</p>}
      {list.length > 0 && (
        <p className="hint">
          {medicare && `Medicare: ${kindOf(kind).medicare} days for this kind of change, for physicians, other practitioners and their groups. Some suppliers get less. `}
          Other payers: the days in Payer settings, or 30 if you set none. Check your contract.
        </p>
      )}
      <div className="row-actions">
        <button type="button" onClick={close}>{saved ? 'Not now' : 'Cancel'}</button>
        <button type="submit" className="primary" disabled={!picked.length || busy}>{picked.length ? `Track ${picked.length} to tell` : 'Track'}</button>
      </div>
    </Modal>
  );
}
