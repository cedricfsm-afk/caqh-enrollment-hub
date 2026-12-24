import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { logPacket } from '../audit/audit';
import { loadChecklistEdits } from '../checklists/store';
import { db } from '../db/db';
import { upsert } from '../db/repo';
import { DocFiles } from '../docs/DocFiles';
import { FilePreview } from '../docs/FilePreview';
import { fileBytes, filesOf, isPage } from '../docs/store';
import { locationName, providerName } from '../export/roster';
import { todayIso } from '../model/dates';
import { isTerminated, type Enrollment, type Location, type Payer, type Provider, type StoredFile } from '../model/types';
import { generateFacilityFiles, generateFiles, usesFullSsn } from '../pdfform/batch';
import { packetFileName } from '../pdfform/pdf';
import { listTemplates } from '../pdfform/store';
import { PickMenu, pickSummary } from '../ui/PickMenu';
import { downloadBytes } from '../ui/download';
import { DownIcon, UpIcon } from '../ui/icons';
import { EmptyState } from '../ui/topics';
import type { Picks } from '../workspace/picks';
import { buildPacket, type Cover, type PacketPart } from './build';
import { neededDocs, packetDocs, type PacketDoc } from './contents';
import { pictures } from './pictures';

const byName = <T,>(name: (x: T) => string) => (a: T, b: T) => name(a).localeCompare(name(b));

/** What the cover sheet says. No SSN or birth date. */
function coverOf(o: { provider: Provider | null; location: Location | null; payer: Payer | null; enrollment?: Enrollment; note: string; date: string }): Cover {
  const { provider: p, location: l, payer, enrollment: e } = o;
  const group = l ? (l.group_name && l.group_name !== locationName(l) ? `${locationName(l)} (${l.group_name})` : locationName(l)) : '';
  return {
    title: 'Enrollment packet', date: o.date, note: o.note,
    facts: [
      ['To', payer?.name ?? ''],
      ['Request', e?.enrollment_action ?? ''],
      ['Provider', p ? [`${p.legal_first_name} ${p.legal_last_name}`.trim(), p.degree].filter(Boolean).join(', ') : ''],
      ['Provider NPI', p?.individual_npi ?? ''],
      ['Specialty', p?.primary_specialty ?? ''],
      ['Group / Facility', group],
      ['Group NPI', l?.group_npi ?? ''],
      ['Tax ID', l?.ein_tin ?? ''],
      ['Address', l ? [l.service_address_1, l.service_address_2, l.service_city, [l.service_state, l.service_zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') : ''],
      ['Contact', l ? [l.cred_contact_name, l.cred_contact_phone, l.cred_contact_email].filter(Boolean).join(', ') : ''],
      ['Reference number', e?.tracking_ref_no ?? ''],
    ],
  };
}

/** One PDF to send a payer: a cover sheet, the filled forms and the documents it asks for. */
export function PacketBuilder({ picks }: { picks: Picks }) {
  const today = todayIso();
  const data = useLiveQuery(async () => {
    const [providers, locations, payers, templates, edits] = await Promise.all([db.providers.toArray(), db.locations.toArray(), db.payers.toArray(), listTemplates(), loadChecklistEdits()]);
    return { providers: providers.sort(byName(providerName)), locations: locations.sort(byName(locationName)), payers: payers.sort(byName((p) => p.name)), templates, edits };
  }, []);
  const [facilityOnly, setFacilityOnly] = useState(false);
  const [payerId, setPayerId] = useState('');
  const [formIds, setFormIds] = useState<string[]>([]);
  const [cover, setCover] = useState(true);
  const [note, setNote] = useState('');
  /** Ticks and order the user changed. Everything else follows the defaults. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [markReady, setMarkReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<StoredFile | null>(null);

  const provider = facilityOnly ? null : data?.providers.find((p) => p.provider_id === picks.providerIds[0]) ?? null;
  const location = data?.locations.find((l) => l.location_id === picks.locationIds[0]) ?? null;
  const payer = data?.payers.find((p) => p.payer_id === payerId) ?? null;
  const pid = provider?.provider_id ?? '', lid = location?.location_id ?? '';
  const files = useLiveQuery(async () => [...(pid ? await filesOf(pid) : []), ...(lid ? await filesOf(lid) : [])], [pid, lid]) ?? [];
  const enrollment = useLiveQuery(async () => (pid && lid && payerId ? db.enrollments.get([pid, lid, payerId]) : undefined), [pid, lid, payerId]);
  if (!data) return null;

  const ready = facilityOnly ? !!location : !!provider;
  const docs = ready ? packetDocs({ provider, location, files, today, needed: neededDocs(provider, location, payer, data.edits, enrollment) }) : [];
  const fits = data.templates.filter((t) => (t.fill_for === 'facility') === facilityOnly);
  const forms = fits.filter((t) => formIds.includes(t.template_id));
  type Item = { key: string; title: string; doc?: PacketDoc };
  const natural: Item[] = [...forms.map((t) => ({ key: `form:${t.template_id}`, title: t.name })), ...docs.map((doc) => ({ key: doc.key, title: doc.doc_type, doc }))];
  const place = (k: string) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  const items = natural.map((x, n) => ({ x, n })).sort((a, b) => place(a.x.key) - place(b.x.key) || a.n - b.n).map((i) => i.x);
  const usable = (i: Item) => !i.doc || (!!i.doc.file && isPage(i.doc.file));
  const isOn = (i: Item) => usable(i) && (ticks[i.key] ?? (!i.doc || (i.doc.needed && !i.doc.expired)));
  const chosen = items.filter(isOn);
  const missing = docs.filter((d) => d.needed && !d.file);
  const move = (at: number, by: number) => {
    const keys = items.map((i) => i.key);
    [keys[at], keys[at + by]] = [keys[at + by], keys[at]];
    setOrder(keys);
  };
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setMsg(''); setError(''); };

  const make = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const parts: PacketPart[] = [];
      const lost: string[] = [];
      for (const i of chosen) {
        const form = i.doc ? undefined : forms.find((t) => `form:${t.template_id}` === i.key);
        if (form) {
          const [f] = facilityOnly ? await generateFacilityFiles(form, { locationIds: [lid], flatten: true }) : await generateFiles(form, { providerIds: [pid], locationId: lid, flatten: true });
          if (f) parts.push({ title: form.name, mime: 'application/pdf', bytes: f.bytes });
        } else if (i.doc?.file) {
          const bytes = await fileBytes(i.doc.file.file_id);
          if (bytes) parts.push({ title: i.title, mime: i.doc.file.mime, bytes }); else lost.push(i.title);
        }
      }
      const out = await buildPacket(cover ? coverOf({ provider, location, payer, enrollment, note, date: today }) : null, parts, pictures);
      const left = [...lost, ...out.skipped];
      if (parts.length === out.skipped.length) { setError(`Nothing could be put in the packet${left.length ? `: ${left.join(', ')} could not be read` : ''}.`); return; }
      const who = provider ? providerName(provider) : locationName(location!);
      const name = packetFileName(who, payer?.name ?? '', today);
      downloadBytes(out.bytes, name, 'application/pdf');
      await logPacket(who, payer?.name ?? '', parts.map((p) => p.title).filter((t) => !left.includes(t)), forms.some((t) => usesFullSsn(t) && chosen.some((c) => c.key === `form:${t.template_id}`)));
      const mark = markReady && enrollment && !left.length;
      if (mark) await upsert('enrollments', { ...enrollment, packet_ready: true }, 'ui');
      setMsg(`Saved ${name}, ${out.pages} page${out.pages === 1 ? '' : 's'}.${mark ? ' The enrollment is marked packet ready.' : ''}`);
      if (left.length) setError(`Left out because the file could not be read: ${left.join(', ')}. Attach a new copy, or send it on its own.`);
    } catch (e) {
      setError(`The packet could not be made: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="expirations pdf-filler packet" aria-label="Packet builder">
      <div className="who-bar" role="group" aria-label="Who this packet is for">
        <div className="who-mode">
          <span aria-hidden="true">Packet is for</span>
          <div className="seg" role="group" aria-label="Packet is for">
            <button type="button" aria-pressed={!facilityOnly} onClick={() => changed(setFacilityOnly)(false)}>Provider</button>
            <button type="button" aria-pressed={facilityOnly} onClick={() => changed(setFacilityOnly)(true)}>Group / Facility only</button>
          </div>
        </div>
        {!facilityOnly && (
          <label className="who-place">Provider<select value={pid} onChange={(e) => { const id = e.target.value; changed(picks.setProviderIds)(() => (id ? [id] : [])); }}>
            <option value="">Pick a provider</option>{data.providers.map((p) => <option key={p.provider_id} value={p.provider_id}>{providerName(p)}{isTerminated(p) ? ' (terminated)' : ''}</option>)}</select></label>
        )}
        <label className="who-place">Group / Facility<select value={lid} onChange={(e) => { const id = e.target.value; changed(picks.setLocationIds)(() => (id ? [id] : [])); }}>
          <option value="">Pick a facility</option>{data.locations.map((l) => <option key={l.location_id} value={l.location_id}>{locationName(l)}{isTerminated(l) ? ' (terminated)' : ''}</option>)}</select></label>
        <label className="who-place">Payer<select value={payerId} onChange={(e) => changed(setPayerId)(e.target.value)}>
          <option value="">Any payer</option>{data.payers.map((p) => <option key={p.payer_id} value={p.payer_id}>{p.name}</option>)}</select></label>
        <button type="button" className="primary" disabled={!chosen.length || busy} onClick={() => void make()}>{busy ? 'Making…' : 'Make packet'}</button>
        {error && <p role="alert" className="pdf-error">{error}</p>}
        {msg && <p role="status" className="exp-msg">{msg}</p>}
      </div>
      {!ready ? (
        <EmptyState icon="file" title="Make one PDF to send a payer">Pick {facilityOnly ? 'the facility' : 'the provider, the facility'} and the payer above. The packet gathers the filled forms and the documents that payer asks for, in order, behind a cover sheet.</EmptyState>
      ) : (
        <>
          <div className="exp-filters">
            <PickMenu label="Forms to fill" summary={pickSummary(forms.map((f) => f.name), fits.length)} search={fits.length > 8 ? 'Find a form' : undefined}>
              {(needle) => {
                const list = fits.filter((t) => t.name.toLowerCase().includes(needle));
                return list.length ? list.map((t) => (
                  <label key={t.template_id} className="inline"><input type="checkbox" checked={formIds.includes(t.template_id)}
                    onChange={(e) => changed(setFormIds)(e.target.checked ? [...formIds, t.template_id] : formIds.filter((x) => x !== t.template_id))} />{t.name}</label>
                )) : <p className="hint">{fits.length ? 'No form matches.' : 'No saved forms yet. Save one in PDF Forms first.'}</p>;
              }}
            </PickMenu>
            <label className="inline"><input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} /> Cover sheet</label>
            {cover && <label>Note on the cover<input className="packet-note" value={note} onChange={(e) => setNote(e.target.value)} /></label>}
            {enrollment && !enrollment.packet_ready && <label className="inline"><input type="checkbox" checked={markReady} onChange={(e) => setMarkReady(e.target.checked)} /> Mark this enrollment packet ready</label>}
          </div>
          {forms.some(usesFullSsn) && <p role="note" className="pdf-warn">A form in this packet has the FULL SSN on it. Send the packet securely.</p>}
          {items.length ? (
            <table className="packet-list" aria-label="What goes in the packet">
              <thead><tr><th>Include</th><th>Document</th><th>File</th><th>Order</th></tr></thead>
              <tbody>{items.map((i, n) => (
                <tr key={i.key}>
                  <td><input type="checkbox" aria-label={`Include ${i.title}${i.doc?.file ? `, ${i.doc.file.file_name}` : ''}`} disabled={!usable(i)} checked={isOn(i)} onChange={(e) => { setTicks({ ...ticks, [i.key]: e.target.checked }); setMsg(''); }} /></td>
                  <td>{i.title}{i.doc && !i.doc.needed && <span className="hint"> not asked for</span>}</td>
                  <td>{!i.doc ? <span className="muted">Filled when you make the packet</span>
                    : !i.doc.file ? <><span className="badge warn">No file yet</span> <DocFiles owner={i.doc.owner} doc={i.doc.doc_type} files={[]} onProblem={setError} /></>
                    : <><button type="button" className="link" aria-label={`Open ${i.title} file ${i.doc.file.file_name}`} onClick={() => setOpen(i.doc!.file)}>{i.doc.file.file_name}</button>
                      {i.doc.expired && <> <span className="badge bad">Expired</span></>}
                      {!isPage(i.doc.file) && <> <span className="badge warn">Only PDFs and pictures fit in a packet</span></>}</>}</td>
                  <td className="packet-move">
                    <button type="button" className="icon-btn" aria-label={`Move ${i.title} up`} disabled={!n} onClick={() => move(n, -1)}><UpIcon /></button>
                    <button type="button" className="icon-btn" aria-label={`Move ${i.title} down`} disabled={n === items.length - 1} onClick={() => move(n, 1)}><DownIcon /></button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="empty">Nothing to put in yet. Pick a form above, or attach files to the {facilityOnly ? 'facility' : 'provider'}&apos;s documents.</p>}
          <p className="hint">{missing.length ? `${missing.length} needed document${missing.length === 1 ? ' has' : 's have'} no file. ` : ''}Boxes on the forms can’t be changed once they are in the packet. Check each page before you sign and send it.</p>
        </>
      )}
      {open && <FilePreview file={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
