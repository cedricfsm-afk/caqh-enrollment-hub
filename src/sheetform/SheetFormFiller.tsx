import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db/db';
import { logAction } from '../db/repo';
import type { SheetTemplate } from '../model/types';
import { SSN_FULL } from '../pdfform/sources';
import { autoMatch, dropAuto, noMatches, savedMatches, setMatch, type Matches } from '../pdfform/auto-match';
import { AutoMatchedNote, AutoTag } from '../pdfform/AutoMatched';
import { parseCsv } from './csv';
import { columnsOf, detectFirstDataRow, detectHeaderRow } from './detect';
import { generateSheet, planRows, usesFullSsnSheet } from './fill';
import { SHEET_SOURCES } from './sources';
import { deleteSheetTemplate, listSheetTemplates, saveSheetTemplate } from './store';
import { suggestColumns } from './suggest';
import { DefaultsUsed } from '../workspace/DefaultsUsed';
import { usePicks, type Picks } from '../workspace/picks';
import { HEAD_ROWS, colLetter, inspectXlsx, type SheetInfo } from './xlsx';
import { EmptyState } from '../ui/topics';

interface Draft extends Matches {
  template_id?: string;
  name: string;
  file_name: string;
  kind: SheetTemplate['kind'];
  bytes: Uint8Array;
  /** xlsx: every worksheet; csv: one pseudo-sheet. */
  sheets: SheetInfo[];
  sheet_name: string;
  header_row: number;
  first_data_row: number;
  row_mode: SheetTemplate['row_mode'];
}

const GROUPS = ['Provider', 'Location', 'Assignment', 'Other'] as const;

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const baseName = (f: string) => f.replace(/\.(xlsx|xlsm|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
const kindOf = (name: string): SheetTemplate['kind'] | 'xls' | null =>
  /\.(xlsx|xlsm)$/i.test(name) ? 'xlsx' : /\.csv$/i.test(name) ? 'csv' : /\.xls$/i.test(name) ? 'xls' : null;
const matchHead = (s: SheetInfo, header_row: number, m: Matches): Matches => autoMatch(m, (current) => suggestColumns(columnsOf(s.head, header_row, colLetter), current));
const filledCount = (s: SheetInfo) => Math.max(0, ...s.head.map((r) => r.filter((v) => v.trim()).length));

/** The visible sheet with the widest header row (payer templates often start with a Read Me tab). */
const bestSheet = (sheets: SheetInfo[]): SheetInfo =>
  [...sheets].sort((a, b) => Number(a.hidden) - Number(b.hidden) || filledCount(b) - filledCount(a))[0];

async function readSheets(kind: SheetTemplate['kind'], bytes: Uint8Array): Promise<SheetInfo[] | string> {
  if (kind === 'csv') {
    const rows = parseCsv(new TextDecoder().decode(bytes)).rows.slice(0, HEAD_ROWS);
    return rows.length ? [{ name: '', path: '', hidden: false, head: rows }] : 'This CSV file is empty.';
  }
  const r = await inspectXlsx(bytes);
  if (r.ok) return r.sheets;
  return r.reason === 'encrypted'
    ? 'This workbook is password-protected. Open it in Excel, remove the password, save, then upload it again.'
    : 'This file could not be read as an Excel workbook (.xlsx).';
}

async function logSheetGeneration(name: string, providers: string[], rows: number, fullSsn: boolean) {
  await logAction({
    action_type: 'SHEET_FORM_GENERATE', entity_type: 'sheet_form', entity_id: name,
    entity_label: `${name}: ${rows} row${rows === 1 ? '' : 's'}`, source: 'ui',
    changes: [
      { field: 'providers', before: null, after: providers.join('; ') },
      { field: 'full_ssn_filled', before: null, after: fullSsn ? 'Yes' : 'No' },
    ],
    snapshot_before: null, reverted: false,
  });
}

export function SheetFormFiller({ picks }: { picks?: Picks }) {
  const own = usePicks();
  const { providerIds: picked, setProviderIds: setPicked, locationIds: locIds, setLocationIds: setLocIds } = picks ?? own;
  const templates = useLiveQuery(listSheetTemplates, []) ?? [];
  const providers = useLiveQuery(() => db.providers.orderBy('legal_last_name').toArray(), []) ?? [];
  const locations = useLiveQuery(() => db.locations.toArray(), []) ?? [];
  const assignments = useLiveQuery(() => db.assignments.toArray(), []) ?? [];
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const rowMode = draft?.row_mode;
  const planned = useLiveQuery(async () => (rowMode ? (await planRows(rowMode, { providerIds: picked, locationIds: locIds })).rows : []), [rowMode, picked, locIds]) ?? [];

  const say = (m: string) => { setMsg(m); setError(''); };
  const fail = (m: string) => { setError(m); setMsg(''); };

  const sheet = draft ? (draft.sheets.find((s) => s.name === draft.sheet_name) ?? draft.sheets[0]) : null;
  const columns = useMemo(() => (sheet && draft ? columnsOf(sheet.head, draft.header_row, colLetter) : []), [sheet, draft]);

  const open = async (bytes: Uint8Array, file_name: string, saved?: SheetTemplate) => {
    const kind = saved?.kind ?? kindOf(file_name);
    if (kind === 'xls') { fail('Old .xls files are not supported. Open it in Excel and use Save As → Excel Workbook (.xlsx), then upload that.'); return; }
    if (!kind) { fail('Upload an Excel (.xlsx) or CSV file.'); return; }
    const sheets = await readSheets(kind, bytes);
    if (typeof sheets === 'string') { fail(sheets); return; }
    const s = (saved && sheets.find((x) => x.name === saved.sheet_name)) || bestSheet(sheets);
    const header_row = saved?.header_row ?? detectHeaderRow(s.head);
    const first_data_row = saved?.first_data_row ?? detectFirstDataRow(s.head, header_row);
    const cols = columnsOf(s.head, header_row, colLetter);
    // Matched as it opens, a saved one too. Columns set by hand stay as they are.
    const before = saved ? savedMatches(saved) : noMatches;
    const now = matchHead(s, header_row, before);
    const added = now.auto.length - before.auto.length;
    const hasLocation = Object.values(now.mapping).some((k) => k.startsWith('location.') || k.startsWith('assignment.'));
    setDraft({
      template_id: saved?.template_id, name: saved?.name ?? baseName(file_name), file_name, kind, bytes, sheets,
      sheet_name: s.name, header_row, first_data_row, ...now,
      row_mode: saved?.row_mode ?? (hasLocation ? 'provider_location' : 'provider'),
    });
    say(saved ? `Opened "${saved.name}".${added ? ` Matched ${added} more column${added === 1 ? '' : 's'}. Save to keep them.` : ''}`
      : `Found ${cols.length} columns${s.name ? ` on sheet "${s.name}"` : ''}. Auto-matched ${added}. Check them, then save.`);
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    await open(new Uint8Array(await file.arrayBuffer()), file.name);
  };

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const setMap = (letter: string, key: string) => setDraft((d) => (d ? { ...d, ...setMatch(d, letter, key) } : d));

  const pickSheet = (name: string) => {
    if (!draft) return;
    const s = draft.sheets.find((x) => x.name === name);
    if (!s) return;
    const header_row = detectHeaderRow(s.head);
    patch({ sheet_name: name, header_row, first_data_row: detectFirstDataRow(s.head, header_row), ...matchHead(s, header_row, noMatches) });
  };

  const toTemplate = (d: Draft): SheetTemplate => ({
    template_id: d.template_id ?? '', name: d.name.trim() || 'Untitled roster', file_name: d.file_name, kind: d.kind,
    file_bytes: d.bytes, sheet_name: d.sheet_name, header_row: d.header_row, first_data_row: d.first_data_row,
    row_mode: d.row_mode, mapping: Object.fromEntries(Object.entries(d.mapping).filter(([, v]) => v)), auto_matched: d.auto, left_blank: d.left_blank, created_at: '', updated_at: '',
  });

  const save = async () => {
    if (!draft) return;
    const { template_id: _id, created_at: _c, updated_at: _u, ...t } = toTemplate(draft);
    const id = await saveSheetTemplate({ ...t, template_id: draft.template_id });
    setDraft({ ...draft, template_id: id });
    say(`Saved template "${t.name}".`);
  };

  const generate = async () => {
    if (!draft || !picked.length) return;
    setBusy(true);
    try {
      const t = toTemplate(draft);
      const r = await generateSheet(t, { providerIds: picked, locationIds: locIds });
      if (!r.rows) { fail('No rows to fill: none of the picked providers are assigned to the picked locations.'); return; }
      download(r.blob, r.name);
      const names = picked.map((id) => providers.find((p) => p.provider_id === id)).filter((p) => !!p)
        .map((p) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', '));
      await logSheetGeneration(t.name, names, r.rows, usesFullSsnSheet(t));
      const notes = [
        r.skipped.length ? `No row for ${r.skipped.join('; ')} (not at the picked locations).` : '',
        r.formulaCells.length ? `Kept ${r.formulaCells.length} formula cell${r.formulaCells.length === 1 ? '' : 's'} from the template (${r.formulaCells.slice(0, 5).join(', ')}${r.formulaCells.length > 5 ? '…' : ''}).` : '',
      ].filter(Boolean).join(' ');
      say(`Filled ${r.rows} row${r.rows === 1 ? '' : 's'}: ${r.name}.${notes ? ` ${notes}` : ''}`);
    } catch (e) {
      fail(`Could not fill: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const mappedCount = draft ? columns.filter((c) => draft.mapping[c.letter]).length : 0;
  const ssnMapped = draft ? Object.values(draft.mapping).includes(SSN_FULL) : false;
  const atPicked = new Set(assignments.filter((a) => locIds.includes(a.location_id)).map((a) => a.provider_id));
  const locName = (id: string) => {
    const l = locations.find((x) => x.location_id === id);
    return l ? l.service_location_name || l.group_name || 'Untitled location' : '';
  };

  return (
    <section className="expirations pdf-filler" aria-label="Excel and CSV form filler">
      <header className="exp-head">
        <h2 className="sr-only">Payer Spreadsheets</h2>
        <div className="actions">
          <label className="button primary">
            Upload payer Excel or CSV template
            <input type="file" accept=".xlsx,.xlsm,.csv,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden
              onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
      </header>
      {error && <p role="alert" className="pdf-error">{error}</p>}
      {msg && <p role="status" className="exp-msg">{msg}</p>}

      <div className="pdf-templates" role="group" aria-label="Saved spreadsheet templates">
        <b>Saved templates:</b>
        {!templates.length && <span className="muted">None yet.</span>}
        {templates.map((t) => (
          <span key={t.template_id} className="pdf-template">
            <button type="button" aria-pressed={draft?.template_id === t.template_id} onClick={() => void open(t.file_bytes, t.file_name, t)}>{t.name}</button>
            <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => {
              if (!window.confirm(`Delete template "${t.name}"?`)) return;
              void deleteSheetTemplate(t.template_id).then(() => { if (draft?.template_id === t.template_id) setDraft(null); say(`Deleted "${t.name}".`); });
            }}>✕</button>
          </span>
        ))}
      </div>
      {!templates.length && !draft && <EmptyState icon="sheet" title="Fill your first spreadsheet">Upload the payer&apos;s Excel or CSV file, match its columns once, and save it as a template. After that, you only pick who goes in.</EmptyState>}

      {draft && sheet && (
        <>
          <div className="exp-filters">
            <label>Template name<input value={draft.name} onChange={(e) => patch({ name: e.target.value })} /></label>
            {draft.kind === 'xlsx' && (
              <label>Sheet to fill
                <select value={draft.sheet_name} onChange={(e) => pickSheet(e.target.value)}>
                  {draft.sheets.map((s) => <option key={s.name} value={s.name}>{s.name}{s.hidden ? ' (hidden)' : ''}</option>)}
                </select>
              </label>
            )}
            <label>Header row
              <input type="number" min={1} max={HEAD_ROWS} value={draft.header_row}
                onChange={(e) => { const n = Math.max(1, Number(e.target.value) || 1); patch({ header_row: n, first_data_row: Math.max(draft.first_data_row, n + 1), ...matchHead(sheet, n, dropAuto(draft)) }); }} />
            </label>
            <label>First row to fill
              <input type="number" min={draft.header_row + 1} value={draft.first_data_row}
                onChange={(e) => patch({ first_data_row: Math.max(draft.header_row + 1, Number(e.target.value) || 1) })} />
            </label>
          </div>
          <div className="exp-filters" role="radiogroup" aria-label="Rows">
            <label className="inline"><input type="radio" name="sheet-rows" checked={draft.row_mode === 'provider_location'} onChange={() => patch({ row_mode: 'provider_location' })} />One row per provider at each location</label>
            <label className="inline"><input type="radio" name="sheet-rows" checked={draft.row_mode === 'provider'} onChange={() => patch({ row_mode: 'provider' })} />One row per provider</label>
          </div>
          <div className="exp-filters">
            <button type="button" onClick={() => void save()}>Save Template</button>
            <span className="muted">{mappedCount} of {columns.length} columns mapped. Unmapped columns stay blank.</span>
          </div>
          <AutoMatchedNote count={draft.auto.length} what="column" onChecked={() => patch({ auto: [] })} />
          {ssnMapped && (
            <p role="note" className="pdf-warn">A column is mapped to the FULL SSN. The filled file will contain it unmasked. Handle and send it securely.</p>
          )}
          {!columns.length && <p className="muted">Row {draft.header_row} has no headers. Pick the row that holds the column names.</p>}
          <table className="pdf-map" aria-label="Column mapper">
            <thead><tr><th>Column</th><th>Header</th><th>Fill with</th></tr></thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.letter}>
                  <td><code>{c.letter}</code></td>
                  <td>{c.header}</td>
                  <td>
                    <select aria-label={`Source for column ${c.letter}`} value={draft.mapping[c.letter] ?? ''} onChange={(e) => setMap(c.letter, e.target.value)}>
                      <option value="">(leave blank)</option>
                      {GROUPS.map((g) => (
                        <optgroup key={g} label={g}>
                          {SHEET_SOURCES.filter((s) => s.group === g).map((s) => (
                            <option key={s.key} value={s.key}>{s.key === SSN_FULL ? '⚠ ' : ''}{s.label}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {draft.auto.includes(c.letter) && <AutoTag />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <fieldset className="pdf-generate">
            <legend>Fill</legend>
            <div role="group" aria-label="Locations to fill">
              <b>Locations:</b>
              {!locations.length && <span className="muted">No locations yet.</span>}
              {locations.map((l) => (
                <label key={l.location_id} className="inline">
                  <input type="checkbox" checked={locIds.includes(l.location_id)}
                    onChange={({ target }) => setLocIds((c) => (target.checked ? [...c, l.location_id] : c.filter((x) => x !== l.location_id)))} />
                  {locName(l.location_id)}
                </label>
              ))}
            </div>
            <div role="group" aria-label="Providers to fill">
              <label className="inline"><input type="checkbox" checked={!!providers.length && picked.length === providers.length}
                onChange={(e) => { const on = e.target.checked; setPicked(() => (on ? providers.map((p) => p.provider_id) : [])); }} />Select all</label>
              {locIds.length > 0 && (
                <button type="button" onClick={() => setPicked(() => providers.filter((p) => atPicked.has(p.provider_id)).map((p) => p.provider_id))}>
                  Pick providers at these locations
                </button>
              )}
              {providers.map((p) => (
                <label key={p.provider_id} className="inline">
                  <input type="checkbox" checked={picked.includes(p.provider_id)}
                    onChange={({ target }) => setPicked((c) => (target.checked ? [...c, p.provider_id] : c.filter((x) => x !== p.provider_id)))} />
                  {p.legal_last_name || '(no last name)'}, {p.legal_first_name}
                  {locIds.length > 0 && !atPicked.has(p.provider_id) && <span className="muted"> (not at picked locations)</span>}
                </label>
              ))}
            </div>
            <DefaultsUsed keys={Object.values(draft.mapping)} rows={planned} />
            <button type="button" disabled={!picked.length || busy} onClick={() => void generate()}>
              {busy ? 'Filling…' : `Download filled ${draft.kind === 'csv' ? 'CSV' : 'Excel file'}`}
            </button>
          </fieldset>
        </>
      )}
    </section>
  );
}
