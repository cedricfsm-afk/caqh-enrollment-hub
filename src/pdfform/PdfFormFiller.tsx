import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db/db';
import type { PdfTemplate } from '../model/types';
import { logPdfGeneration } from '../audit/audit';
import { generateFacilityFiles, generateFiles, packageFiles, usesFullSsn } from './batch';
import { autoMatch, noMatches, savedMatches, setMatch, type Matches } from './auto-match';
import { flipSide, worksWithoutProvider, type TwoSided } from './facility-only';
import { locationName, providerName } from '../export/roster';
import { AutoMatchedNote, AutoTag } from './AutoMatched';
import { inspectPdf, type PdfFieldInfo } from './pdf';
import { SAMPLE_FORM_FILE, makeSampleForm } from './sample-form';
import { describeKey, SOURCES, SSN_FULL, sourceByKey, splitKey } from './sources';
import { isTsca, TSCA_NAME } from './presets/tsca';
import { deleteTemplate, listTemplates, saveTemplate } from './store';
import { suggestMapping } from './suggest';
import { DefaultsUsed } from '../workspace/DefaultsUsed';
import { usePicks, type Picks } from '../workspace/picks';
import { WhoBar } from '../workspace/WhoBar';
import { EmptyState } from '../ui/topics';

interface Draft extends TwoSided {
  file_name: string;
  bytes: Uint8Array;
  fields: PdfFieldInfo[];
}

const GROUPS = ['Provider', 'CAQH details', 'Location', 'Assignment', 'Other'] as const;

/**
 * Source picker. Long forms (over 150 fields) can have 1,000+ rows, so there the full option list is only built once the box is used.
 * Values with a condition ("…=Female") or fixed text show as one extra option.
 */
function SourceSelect({ field, value, onChange, eager, facilityOnly }: { field: string; value: string; onChange: (v: string) => void; eager: boolean; facilityOnly: boolean }) {
  const [used, setOpen] = useState(false);
  const open = eager || used;
  const groups = GROUPS.map((g) => ({ g, list: SOURCES.filter((s) => s.group === g && (!facilityOnly || worksWithoutProvider(s.key))) })).filter((x) => x.list.length);
  const custom = value && (!sourceByKey(value) || value.includes('=') || value.startsWith('const:'));
  return (
    <select aria-label={`Source for ${field}`} value={value} onChange={(e) => onChange(e.target.value)}
      onFocus={() => setOpen(true)} onMouseDown={() => setOpen(true)}>
      <option value="">(leave blank)</option>
      {custom && <option value={value}>{describeKey(value)}</option>}
      {!open && value && !custom && <option value={value}>{describeKey(value)}</option>}
      {open && groups.map(({ g, list }) => (
        <optgroup key={g} label={g}>
          {list.map((s) => (
            <option key={s.key} value={s.key}>{s.key === SSN_FULL ? '⚠ ' : ''}{s.label} ({s.key})</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
const REASON: Record<'flat' | 'encrypted' | 'not_pdf', string> = {
  flat: 'This PDF has no fillable fields (it is flat). Get the fillable AcroForm version of this form, then upload that.',
  encrypted: 'This PDF is password-protected. Remove the protection (or get an unlocked copy), then upload it again.',
  not_pdf: 'This file could not be read as a PDF.',
};

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const rematch = (fields: PdfFieldInfo[]) => (m: Matches, facilityOnly: boolean): Matches => autoMatch(m, (current) => suggestMapping(fields, current, facilityOnly));
const baseName = (f: string) => f.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();

export function PdfFormFiller({ picks }: { picks?: Picks }) {
  const own = usePicks();
  const who = picks ?? own;
  const { providerIds: picked, locationIds } = who;
  // A PDF covers one location: the first one ticked.
  const locationId = locationIds[0] ?? '';
  const templates = useLiveQuery(listTemplates, []) ?? [];
  const providers = useLiveQuery(() => db.providers.toArray().then((all) => all.sort((a, b) => a.legal_last_name.localeCompare(b.legal_last_name))), []) ?? [];
  const locations = useLiveQuery(() => db.locations.toArray(), []) ?? [];
  const assignments = useLiveQuery(() => db.assignments.toArray(), []) ?? [];
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [editable, setEditable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [facilityOnly, setFacilityOnly] = useState(false);
  const chosen = facilityOnly ? locationIds.filter((id) => locations.some((l) => l.location_id === id)) : picked;

  const say = (m: string) => { setMsg(m); setError(''); };
  const fail = (m: string) => { setError(m); setMsg(''); };

  const switchMode = (on: boolean) => {
    setFacilityOnly(on);
    if (!draft || draft.facilityOnly === on) return;
    setDraft(flipSide(draft, rematch(draft.fields)));
    setMsg('');
  };

  const open = async (bytes: Uint8Array, file_name: string, saved?: PdfTemplate) => {
    const r = await inspectPdf(bytes);
    if (!r.ok) { fail(REASON[r.reason]); if (!saved) setDraft(null); return; }
    // Every form is matched as it opens, a saved one too: it gains the matches the app has learned since.
    // Boxes set by hand stay as they are, and the full SSN is never matched.
    const before = saved ? savedMatches(saved) : { ...noMatches, mapping: Object.fromEntries(r.fields.map((f) => [f.name, ''])) };
    // A saved form opens the way it was saved. One from before this choice existed follows the switch.
    const forFacility = saved?.fill_for ? saved.fill_for === 'facility' : facilityOnly;
    const flip = forFacility && !!saved && !saved.fill_for;
    const now = rematch(r.fields)(before, forFacility && !flip);
    const next: Draft = {
      template_id: saved?.template_id, name: saved?.name ?? baseName(file_name), file_name, bytes, fields: r.fields, facilityOnly: forFacility && !flip, ...now,
    };
    setDraft(flip ? flipSide(next, rematch(r.fields)) : next);
    setFacilityOnly(forFacility);
    if (flip) { say(`Opened "${saved.name}" for a group or facility. Check the matches, then save it as its own template.`); return; }
    const added = now.auto.length - before.auto.length;
    const known = isTsca(r.fields) ? `Recognized the ${TSCA_NAME}. The SSN box is left for you to map by hand. ` : '';
    say(saved ? `Opened "${saved.name}".${added ? ` Matched ${added} more field${added === 1 ? '' : 's'}. Save to keep them.` : ''}${forFacility !== facilityOnly ? ` It is set up for ${forFacility ? 'a group or facility only' : 'providers'}.` : ''}`
      : `${known}Found ${r.fields.length} fillable fields and auto-matched ${added}. Check them, then save.`);
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    await open(new Uint8Array(await file.arrayBuffer()), file.name);
  };

  const setMap = (field: string, key: string) => setDraft((d) => (d ? { ...d, ...setMatch(d, field, key) } : d));
  const mappedCount = draft ? Object.values(draft.mapping).filter(Boolean).length : 0;
  const ssnMapped = draft ? usesFullSsn(draft) : false;
  const auto = new Set(draft?.auto);

  const save = async () => {
    if (!draft) return;
    const id = await saveTemplate({ template_id: draft.template_id, name: draft.name, file_name: draft.file_name, pdf_bytes: draft.bytes, mapping: draft.mapping, auto_matched: draft.auto, left_blank: draft.left_blank, fill_for: draft.facilityOnly ? 'facility' : 'provider' });
    setDraft({ ...draft, template_id: id });
    say(`Saved template "${draft.name.trim() || 'Untitled form'}".`);
  };

  const generate = async () => {
    if (!draft || !chosen.length) return;
    setBusy(true);
    try {
      const t: PdfTemplate = {
        template_id: draft.template_id ?? '', name: draft.name.trim() || 'Untitled form', file_name: draft.file_name,
        pdf_bytes: draft.bytes, mapping: draft.mapping, created_at: '', updated_at: '',
      };
      const files = facilityOnly ? await generateFacilityFiles(t, { locationIds, flatten: !editable })
        : await generateFiles(t, { providerIds: picked, locationId, flatten: !editable });
      const out = await packageFiles(files, t.name);
      download(out.blob, out.name);
      const names = facilityOnly ? locationIds.flatMap((id) => locations.filter((l) => l.location_id === id).map(locationName))
        : picked.flatMap((id) => providers.filter((p) => p.provider_id === id).map(providerName));
      await logPdfGeneration(t.name, names.slice(0, files.length), usesFullSsn(t), facilityOnly ? 'facilities' : 'providers');
      say(`Generated ${files.length} PDF${files.length === 1 ? '' : 's'}: ${out.name}`);
    } catch (e) {
      fail(`Could not generate: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="expirations pdf-filler" aria-label="PDF form filler">
      <WhoBar picks={who} providers={providers} locations={locations} assignments={assignments} oneLocation facilityOnly={facilityOnly} onFacilityOnly={switchMode}>
        {draft && (
          <>
            <div role="radiogroup" aria-label="Output">
              <label className="inline"><input type="radio" name="pdf-out" checked={editable} onChange={() => setEditable(true)} />Keep Fields Editable</label>
              <label className="inline"><input type="radio" name="pdf-out" checked={!editable} onChange={() => setEditable(false)} />Flatten PDF</label>
            </div>
            <button type="button" className="primary" disabled={!chosen.length || busy} onClick={() => void generate()}>
              {busy ? 'Generating…' : chosen.length > 1 ? `Generate ${chosen.length} PDFs (.zip)` : 'Generate PDF'}
            </button>
          </>
        )}
        {error && <p role="alert" className="pdf-error">{error}</p>}
        {msg && <p role="status" className="exp-msg">{msg}</p>}
      </WhoBar>
      {draft && (
        <DefaultsUsed keys={Object.values(draft.mapping).map((k) => splitKey(k).base)}
          rows={facilityOnly ? locations.filter((l) => locationIds.includes(l.location_id)).map((location) => ({ provider: null, location })) : providers.filter((p) => picked.includes(p.provider_id)).map((provider) => ({ provider, location: locations.find((l) => l.location_id === locationId) ?? null }))} />
      )}
      {ssnMapped && (
        <p role="note" className="pdf-warn">A field is mapped to the FULL SSN. Generated PDFs will contain it unmasked. Handle and send them securely.</p>
      )}
      <header className="exp-head">
        <h2 className="sr-only">PDF Forms</h2>
        <p className="pdf-notice">Use the original fillable PDF from the payer. A scanned, faxed or flattened copy has no fields to fill.</p>
        <div className="actions">
          <button type="button" onClick={() => void makeSampleForm().then((b) => download(new Blob([b as BlobPart], { type: 'application/pdf' }), SAMPLE_FORM_FILE))}>
            Download Sample Test PDF
          </button>
          <label className="button primary">
            Upload blank fillable PDF
            <input type="file" accept="application/pdf" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
      </header>

      <div className="pdf-templates" role="group" aria-label="Saved templates">
        <b>Saved templates:</b>
        {!templates.length && <span className="muted">None yet.</span>}
        {templates.map((t) => (
          <span key={t.template_id} className="pdf-template">
            <button type="button" aria-pressed={draft?.template_id === t.template_id} onClick={() => void open(t.pdf_bytes, t.file_name, t)}>{t.name}</button>
            <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => {
              if (!window.confirm(`Delete template "${t.name}"?`)) return;
              void deleteTemplate(t.template_id).then(() => { if (draft?.template_id === t.template_id) setDraft(null); say(`Deleted "${t.name}".`); });
            }}>✕</button>
          </span>
        ))}
      </div>
      {!templates.length && !draft && <EmptyState icon="file" title="Fill your first form">Upload the payer&apos;s blank PDF, match its boxes once, and save it as a template. After that, you only pick the provider or the facility.</EmptyState>}

      {draft && (
        <>
          <div className="exp-filters">
            <label>Template name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <button type="button" onClick={() => void save()}>Save Template</button>
            <span className="muted">{mappedCount} of {draft.fields.length} fields mapped</span>
          </div>
          <AutoMatchedNote count={draft.auto.length} what="field" onChecked={() => setDraft({ ...draft, auto: [] })} />
          <table className="pdf-map" aria-label="Field mapper">
            <thead><tr><th>PDF Field</th><th>Fill with</th></tr></thead>
            <tbody>
              {draft.fields.map((f) => (
                <tr key={f.name}>
                  <td><code>{f.name}</code> <span className="muted">{f.type}{f.options.length ? `: ${f.options.join(' / ')}` : ''}</span></td>
                  <td>
                    <SourceSelect field={f.name} value={draft.mapping[f.name] ?? ''} onChange={(v) => setMap(f.name, v)} eager={draft.fields.length <= 150} facilityOnly={facilityOnly} />
                    {auto.has(f.name) && <AutoTag />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
