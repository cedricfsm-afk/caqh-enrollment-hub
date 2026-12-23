import { useRef, useState, type ReactNode } from 'react';
import { readFile, readPasted, type ImportSource as Source, type ReadResult } from '../enroll-import/read';
import { toCsv } from '../export/format';
import { downloadText } from '../ui/download';

interface Props {
  /** The instructions shown beside the file picker. */
  guide: ReactNode;
  example: ReactNode;
  pasteLabel: string;
  fileLabel: string;
  template: { headers: string[]; fileName: string };
  pasted: string;
  onPasted: (text: string) => void;
  onLoad: (s: Source) => void;
  onCancel: () => void;
}

/** First step of a bulk import: an Excel or CSV file (picked or dropped), or pasted rows. */
export function ImportSource({ guide, example, pasteLabel, fileLabel, template, pasted, onPasted, onLoad, onCancel }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = (r: ReadResult) => (r.ok ? onLoad(r.source) : setError(r.error));
  const loadFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    let r: ReadResult;
    try { r = await readFile(f); } catch { r = { ok: false, error: 'This file could not be read.' }; }
    setBusy(false);
    load(r);
  };
  return (
    <div className="imp-body" onDrop={(e) => { e.preventDefault(); e.stopPropagation(); void loadFile(e.dataTransfer.files[0]); }}>
      <div className="imp-start-grid">
      {guide}
      <div className="imp-body">
      <div className="row-actions imp-start">
        <button type="button" className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>Choose Excel or CSV file</button>
        <input ref={fileInput} type="file" hidden aria-label={fileLabel} accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" onClick={() => downloadText(toCsv(template.headers, []), template.fileName)}>Download template</button>
      </div>
      <label className="imp-paste">{pasteLabel}
        <textarea rows={5} value={pasted} onChange={(e) => onPasted(e.target.value)} />
      </label>
      {example}
      {error && <p role="alert" className="error">{error}</p>}
      </div>
      </div>
      <div className="row-actions imp-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" disabled={!pasted.trim()} onClick={() => load(readPasted(pasted))}>Use pasted rows</button>
      </div>
    </div>
  );
}
