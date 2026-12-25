import { useEffect, useRef, useState } from 'react';
import { fmtDateTime } from '../../core/model/dates';
import type { StoredFile } from '../../core/model/types';
import { openPdf } from '../../files/extract';
import { downloadBytes } from '../../ui/download';
import { Modal } from '../../ui/Modal';
import { fileBytes, isPage, removeFile, sizeText } from './store';

const FIRST_PAGES = 10;

/** Draws the pages here, so the file never leaves the app to be looked at. */
function PdfPages({ bytes, name }: { bytes: Uint8Array; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages: number } | 'loading' | 'bad'>('loading');
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    let close = () => {};
    void (async () => {
      const doc = await openPdf(bytes);
      close = () => void doc.loadingTask.destroy();
      const shown = Math.min(doc.numPages, all ? Infinity : FIRST_PAGES);
      const canvases: HTMLCanvasElement[] = [];
      for (let i = 1; i <= shown && alive; i++) {
        const page = await doc.getPage(i);
        const width = Math.min(900, box.current?.clientWidth || 700);
        const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1) });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `${name}, page ${i} of ${doc.numPages}`);
        await page.render({ canvas, viewport }).promise;
        canvases.push(canvas);
        if (alive) { box.current?.replaceChildren(...canvases); setState({ pages: doc.numPages }); }
      }
    })().catch(() => { if (alive) setState('bad'); }).finally(() => { if (!alive) close(); });
    return () => { alive = false; close(); };
  }, [bytes, name, all]);
  return (
    <>
      {state === 'loading' && <p role="status">Opening…</p>}
      {state === 'bad' && <p className="warning">This PDF can’t be shown here. It may be damaged or password-protected. Download it to open it in another app.</p>}
      <div ref={box} className="file-pages" />
      {typeof state === 'object' && !all && state.pages > FIRST_PAGES && <button type="button" onClick={() => setAll(true)}>Show all {state.pages} pages</button>}
    </>
  );
}

function Picture({ bytes, file }: { bytes: Uint8Array; file: StoredFile }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: file.mime }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bytes, file.mime]);
  return url ? <div className="file-pages"><img src={url} alt={file.file_name} /></div> : null;
}

/** One attached file: see it, save a copy, or take it off the record. */
export function FilePreview({ file, onClose }: { file: StoredFile; onClose: () => void }) {
  const [bytes, setBytes] = useState<Uint8Array | null | undefined>();
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let alive = true;
    void fileBytes(file.file_id).then((b) => { if (alive) setBytes(b); }).catch(() => { if (alive) setBytes(null); });
    return () => { alive = false; };
  }, [file.file_id]);
  return (
    <Modal label={`File: ${file.file_name}`} onClose={onClose} className="wide file-view">
      <h2>{file.doc_type}</h2>
      <p className="hint">{file.file_name} · {sizeText(file.size)} · added {fmtDateTime(file.added_at)}</p>
      <div className="file-body" tabIndex={0} role="group" aria-label="File content">
        {bytes === undefined ? <p role="status">Opening…</p>
          : bytes === null ? <p className="warning">This file is not on this computer. Restore the document backups (files named “documents”) to bring it back.</p>
          : !isPage(file) ? <p>This kind of file can’t be shown here. Download it to open it.</p>
          : file.mime === 'application/pdf' ? <PdfPages bytes={bytes} name={file.file_name} /> : <Picture bytes={bytes} file={file} />}
      </div>
      {asking && (
        <div role="alertdialog" aria-label="Confirm remove" className="confirm">
          <p>Remove this file? You can bring it back from the Audit Log until that entry is pruned.</p>
          <button type="button" autoFocus onClick={() => setAsking(false)}>Keep</button>
          <button type="button" className="danger" onClick={() => void removeFile(file.file_id).then(onClose)}>Remove</button>
        </div>
      )}
      <div className="row-actions">
        <button type="button" className="danger-quiet" onClick={() => setAsking(true)}>Remove file</button>
        <button type="button" disabled={!bytes} onClick={() => bytes && downloadBytes(bytes, file.file_name, file.mime)}>Download</button>
        <button type="button" className="primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
