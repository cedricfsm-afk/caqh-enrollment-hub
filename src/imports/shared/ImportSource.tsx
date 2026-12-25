import { useRef, useState, type ReactNode } from 'react';
import { readFile, readPasted, type ImportSource as Source, type ReadResult } from '../enrollments/read';
import { toCsv } from '../../files/format';
import { downloadText } from '../../ui/download';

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
  /** PDFs this import can read too. Gives back what is wrong when none of them could be used. */
  pdfs?: { button: string; label: string; onLoad: (files: File[]) => Promise<string[]> };
  onCancel: () => void;
}

/** First step of a bulk import: an Excel or CSV file (picked or dropped), or pasted rows. */
export function ImportSource({ guide, example, pasteLabel, fileLabel, template, pasted, onPasted, onLoad, onCancel, pdfs }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const load = (r: ReadResult) => (r.ok ? onLoad(r.source) : setErrors([r.error]));
  const loadFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    let r: ReadResult;
    try { r = await readFile(f); } catch { r = { ok: false, error: 'This file could not be read.' }; }
    setBusy(false);
    load(r);
  };
  const loadPdfs = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setErrors([]);
    const wrong = await pdfs!.onLoad(files);
    // Nothing left to show when the import went on to its next step.
    if (!wrong.length) return;
    setErrors(wrong);
    setBusy(false);
  };
  const drop = (files: File[]) => {
    const pdf = pdfs ? files.filter((f) => /\.pdf$/i.test(f.name)) : [];
    void (pdf.length ? loadPdfs(pdf) : loadFile(files[0]));
  };
  return (
    <div className="imp-body" onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop([...e.dataTransfer.files]); }}>
      <div className="imp-start-grid">
      {guide}
      <div className="imp-body">
      <div className="row-actions imp-start">
        <button type="button" className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>Choose Excel or CSV file</button>
        <input ref={fileInput} type="file" hidden aria-label={fileLabel} accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        {pdfs && <button type="button" disabled={busy} onClick={() => pdfInput.current?.click()}>{pdfs.button}</button>}
        {pdfs && <input ref={pdfInput} type="file" hidden multiple aria-label={pdfs.label} accept=".pdf"
          onChange={(e) => { void loadPdfs([...(e.target.files ?? [])]); e.target.value = ''; }} />}
        <button type="button" onClick={() => downloadText(toCsv(template.headers, []), template.fileName)}>Download template</button>
      </div>
      <label className="imp-paste">{pasteLabel}
        <textarea rows={5} value={pasted} onChange={(e) => onPasted(e.target.value)} />
      </label>
      {example}
      {!!errors.length && <div role="alert" className="error">{errors.map((e) => <div key={e}>{e}</div>)}</div>}
      </div>
      </div>
      <div className="row-actions imp-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" disabled={!pasted.trim()} onClick={() => load(readPasted(pasted))}>Use pasted rows</button>
      </div>
    </div>
  );
}
