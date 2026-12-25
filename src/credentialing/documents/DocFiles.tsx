import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StoredFile } from '../../core/model/types';
import { FilePreview } from './FilePreview';
import { attachFile, type FileOwner } from './store';

/** The files kept for one document, newest first, and the button that adds one. */
export function DocFiles({ owner, doc, files, onAttached, onProblem }: {
  owner: FileOwner; doc: string; files: StoredFile[];
  onAttached?: () => void; onProblem: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<StoredFile | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async (picked: File[]) => {
    setBusy(true);
    onProblem('');
    try {
      for (const f of picked) await attachFile(owner, doc, f.name, new Uint8Array(await f.arrayBuffer()));
      onAttached?.();
    } catch (e) {
      onProblem((e as Error)?.name === 'QuotaExceededError' ? 'There is no room left on this computer for that file.' : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="doc-files">
      {files.map((f) => <button key={f.file_id} type="button" className="link" title={f.file_name} aria-label={`Open ${doc} file ${f.file_name}`} onClick={() => setOpen(f)}>{f.file_name}</button>)}
      <button type="button" className="quiet" disabled={busy} aria-label={`${files.length ? 'Add another file for' : 'Attach a file for'} ${doc}`} onClick={() => input.current?.click()}>{busy ? 'Saving…' : files.length ? 'Add' : 'Attach'}</button>
      <input ref={input} type="file" multiple hidden data-testid={`file-${doc}`} onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {/* Outside any dialog this sits in, which would otherwise clip it. */}
      {open && createPortal(<FilePreview file={open} onClose={() => setOpen(null)} />, document.querySelector('.workspace') ?? document.body)}
    </span>
  );
}
