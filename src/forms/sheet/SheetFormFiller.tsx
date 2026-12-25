import { locationName, providerName } from '../../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../../core/db/db';
import { logAction } from '../../core/db/repo';
import type { SheetTemplate } from '../../core/model/types';
import { SSN_FULL } from '../pdf/sources';
import { autoMatch, dropAuto, noMatches, savedMatches, setMatch, type Matches } from '../pdf/auto-match';
import { flipSide, worksWithoutProvider, type TwoSided } from '../pdf/facility-only';
import { AutoMatchedNote, AutoTag } from '../pdf/AutoMatched';
import { parseCsv } from '../../files/csv';
import { columnsOf, detectFirstDataRow, detectHeaderRow } from './detect';
import { generateSheet, planRows, usesFullSsnSheet } from './fill';
import { SHEET_SOURCES, sheetSourceByKey } from './sources';
import { deleteSheetTemplate, listSheetTemplates, saveSheetTemplate } from './store';
import { suggestColumns } from './suggest';
import { DefaultsUsed } from '../shared/DefaultsUsed';
import { usePicks, type Picks } from '../shared/picks';
import { WhoBar } from '../shared/WhoBar';
import { HEAD_ROWS, colLetter, inspectXlsx, type SheetInfo } from '../../files/xlsx';
import { SearchSelect } from '../../ui/SearchSelect';
import { EmptyState } from '../../ui/topics';
import { CloseIcon } from '../../ui/icons';

interface Draft extends TwoSided {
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

const BLANK = '(leave blank)';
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
const matchHead = (s: SheetInfo, header_row: number, m: Matches, facilityOnly: boolean): Matches => autoMatch(m, (current) => suggestColumns(columnsOf(s.head, header_row, colLetter), current, facilityOnly));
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

async function logSheetGeneration(name: string, who: 'providers' | 'facilities', names: string[], rows: number, fullSsn: boolean) {
  await logAction({
    action_type: 'SHEET_FORM_GENERATE', entity_type: 'sheet_form', entity_id: name,
    entity_label: `${name}: ${rows} row${rows === 1 ? '' : 's'}`, source: 'ui',
    changes: [
      { field: who, before: null, after: names.join('; ') },
      { field: 'full_ssn_filled', before: null, after: fullSsn ? 'Yes' : 'No' },
    ],
    snapshot_before: null, reverted: false,
  });
}

export function SheetFormFiller({ picks }: { picks?: Picks }) {
  const own = usePicks();
  const who = picks ?? own;
  const { providerIds: picked, locationIds: locIds } = who;
  const templates = useLiveQuery(listSheetTemplates, []) ?? [];
  const providers = useLiveQuery(() => db.providers.toArray().then((all) => all.sort((a, b) => a.legal_last_name.localeCompare(b.legal_last_name))), []) ?? [];
  const locations = useLiveQuery(() => db.locations.toArray(), []) ?? [];
  const assignments = useLiveQuery(() => db.assignments.toArray(), []) ?? [];
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [facilityOnly, setFacilityOnly] = useState(false);
  const chosen = facilityOnly ? locIds.filter((id) => locations.some((l) => l.location_id === id)) : picked;

  const rowMode = draft?.row_mode;
  const planned = useLiveQuery(async () => (rowMode ? (await planRows(rowMode, { providerIds: picked, locationIds: locIds, facilityOnly })).rows : []), [rowMode, picked, locIds, facilityOnly]) ?? [];

  const say = (m: string) => { setMsg(m); setError(''); };
  const fail = (m: string) => { setError(m); setMsg(''); };

  const sheet = draft ? (draft.sheets.find((s) => s.name === draft.sheet_name) ?? draft.sheets[0]) : null;
  const columns = useMemo(() => (sheet && draft ? columnsOf(sheet.head, draft.header_row, colLetter) : []), [sheet, draft]);

  const switchMode = (on: boolean) => {
    setFacilityOnly(on);
    if (!draft || !sheet || draft.facilityOnly === on) return;
    setDraft(flipSide(draft, (m, f) => matchHead(sheet, draft.header_row, m, f)));
    setMsg('');
  };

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
    // A saved form opens the way it was saved. One from before this choice existed follows the switch.
    const forFacility = saved?.fill_for ? saved.fill_for === 'facility' : facilityOnly;
    const flip = forFacility && !!saved && !saved.fill_for;
    const now = matchHead(s, header_row, before, forFacility && !flip);
    const added = now.auto.length - before.auto.length;
    const hasLocation = Object.values(now.mapping).some((k) => k.startsWith('location.') || k.startsWith('assignment.'));
    const next: Draft = {
      template_id: saved?.template_id, name: saved?.name ?? baseName(file_name), file_name, kind, bytes, sheets,
      sheet_name: s.name, header_row, first_data_row, facilityOnly: forFacility && !flip, ...now,
      row_mode: saved?.row_mode ?? (hasLocation ? 'provider_location' : 'provider'),
    };
    setDraft(flip ? flipSide(next, (m, f) => matchHead(s, header_row, m, f)) : next);
    setFacilityOnly(forFacility);
    if (flip) { say(`Opened "${saved.name}" for a group or facility. Check the matches, then save it as its own template.`); return; }
    say(saved ? `Opened "${saved.name}".${added ? ` Matched ${added} more column${added === 1 ? '' : 's'}. Save to keep them.` : ''}${forFacility !== facilityOnly ? ` It is set up for ${forFacility ? 'a group or facility only' : 'providers'}.` : ''}`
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
    patch({ sheet_name: name, header_row, first_data_row: detectFirstDataRow(s.head, header_row), ...matchHead(s, header_row, noMatches, facilityOnly), other: undefined });
  };

  const toTemplate = (d: Draft): SheetTemplate => ({
    template_id: d.template_id ?? '', name: d.name.trim() || 'Untitled roster', file_name: d.file_name, kind: d.kind,
    file_bytes: d.bytes, sheet_name: d.sheet_name, header_row: d.header_row, first_data_row: d.first_data_row,
    row_mode: d.row_mode, fill_for: d.facilityOnly ? 'facility' : 'provider', mapping: Object.fromEntries(Object.entries(d.mapping).filter(([, v]) => v)), auto_matched: d.auto, left_blank: d.left_blank, created_at: '', updated_at: '',
  });

  const save = async () => {
    if (!draft) return;
    const { template_id: _id, created_at: _c, updated_at: _u, ...t } = toTemplate(draft);
    const id = await saveSheetTemplate({ ...t, template_id: draft.template_id });
    setDraft({ ...draft, template_id: id });
    say(`Saved template "${t.name}".`);
  };

  const generate = async () => {
    if (!draft || !chosen.length) return;
    setBusy(true);
    try {
      const t = toTemplate(draft);
      const r = await generateSheet(t, { providerIds: picked, locationIds: locIds, facilityOnly });
      if (!r.rows) { fail('No rows to fill: none of the picked providers are assigned to the picked locations.'); return; }
      download(r.blob, r.name);
      const names = facilityOnly ? locIds.flatMap((id) => locations.filter((l) => l.location_id === id).map(locationName))
        : picked.flatMap((id) => providers.filter((p) => p.provider_id === id).map(providerName));
      await logSheetGeneration(t.name, facilityOnly ? 'facilities' : 'providers', names, r.rows, usesFullSsnSheet(t));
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

  const groups = () => [
    { label: '', options: [{ value: '', label: BLANK }] },
    ...GROUPS.map((g) => ({
      label: g, options: SHEET_SOURCES.filter((x) => x.group === g && (!facilityOnly || worksWithoutProvider(x.key)))
        .map((x) => ({ value: x.key, label: `${x.key === SSN_FULL ? '⚠ ' : ''}${x.label}`, find: x.key })),
    })).filter((g) => g.options.length),
  ];
  const mappedCount = draft ? columns.filter((c) => draft.mapping[c.letter]).length : 0;
  const ssnMapped = draft ? Object.values(draft.mapping).includes(SSN_FULL) : false;

  return (
    <section className="expirations pdf-filler" aria-label="Excel and CSV form filler">
      <WhoBar picks={who} providers={providers} locations={locations} assignments={assignments} facilityOnly={facilityOnly} onFacilityOnly={switchMode}>
        {draft && (
          <button type="button" className="primary" disabled={!chosen.length || busy} onClick={() => void generate()}>
            {busy ? 'Filling…' : `Download filled ${draft.kind === 'csv' ? 'CSV' : 'Excel file'}`}
          </button>
        )}
        {error && <p role="alert" className="pdf-error">{error}</p>}
        {msg && <p role="status" className="exp-msg">{msg}</p>}
      </WhoBar>
      {draft && <DefaultsUsed keys={Object.values(draft.mapping)} rows={planned} />}
      {ssnMapped && (
        <p role="note" className="pdf-warn">A column is mapped to the FULL SSN. The filled file will contain it unmasked. Handle and send it securely.</p>
      )}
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

      <div className="pdf-templates" role="group" aria-label="Saved spreadsheet templates">
        <b>Saved templates:</b>
        {!templates.length && <span className="muted">None yet.</span>}
        {templates.map((t) => (
          <span key={t.template_id} className="pdf-template">
            <button type="button" aria-pressed={draft?.template_id === t.template_id} onClick={() => void open(t.file_bytes, t.file_name, t)}>{t.name}</button>
            <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => {
              if (!window.confirm(`Delete template "${t.name}"?`)) return;
              void deleteSheetTemplate(t.template_id).then(() => { if (draft?.template_id === t.template_id) setDraft(null); say(`Deleted "${t.name}".`); });
            }}><CloseIcon /></button>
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
                onChange={(e) => { const n = Math.max(1, Number(e.target.value) || 1); patch({ header_row: n, first_data_row: Math.max(draft.first_data_row, n + 1), ...matchHead(sheet, n, dropAuto(draft), facilityOnly), other: undefined }); }} />
            </label>
            <label>First row to fill
              <input type="number" min={draft.header_row + 1} value={draft.first_data_row}
                onChange={(e) => patch({ first_data_row: Math.max(draft.header_row + 1, Number(e.target.value) || 1) })} />
            </label>
          </div>
          {facilityOnly ? <p className="muted">One row per group or facility.</p> : <div className="exp-filters" role="radiogroup" aria-label="Rows">
            <label className="inline"><input type="radio" name="sheet-rows" checked={draft.row_mode === 'provider_location'} onChange={() => patch({ row_mode: 'provider_location' })} />One row per provider at each location</label>
            <label className="inline"><input type="radio" name="sheet-rows" checked={draft.row_mode === 'provider'} onChange={() => patch({ row_mode: 'provider' })} />One row per provider</label>
          </div>}
          <div className="exp-filters">
            <button type="button" onClick={() => void save()}>Save Template</button>
            <span className="muted">{mappedCount} of {columns.length} columns mapped. Unmapped columns stay blank.</span>
          </div>
          <AutoMatchedNote count={draft.auto.length} what="column" onChecked={() => patch({ auto: [] })} />
          {!columns.length && <p className="muted">Row {draft.header_row} has no headers. Pick the row that holds the column names.</p>}
          <table className="pdf-map" aria-label="Column mapper">
            <thead><tr><th>Column</th><th>Header</th><th>Fill with</th></tr></thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.letter}>
                  <td><code>{c.letter}</code></td>
                  <td>{c.header}</td>
                  <td>
                    <SearchSelect label={`Source for column ${c.letter}`} value={draft.mapping[c.letter] ?? ''} groups={groups}
                      text={sheetSourceByKey(draft.mapping[c.letter] ?? '')?.label ?? (draft.mapping[c.letter] || BLANK)} onChange={(v) => setMap(c.letter, v)} />
                    {draft.auto.includes(c.letter) && <AutoTag />}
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
