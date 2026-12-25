import { useRef, useState, type DragEvent } from 'react';
import { Modal } from '../../ui/Modal';
import { ImportGuide, ImportSteps } from '../shared/ImportGuide';

export const CAQH_STEPS = ['Choose PDFs', 'Check and apply'] as const;

/** First window of the CAQH import: how to get the PDF, then the file picker. */
export function CaqhImport({ onFiles, onClose, onNoCaqh }: { onFiles: (files: File[]) => Promise<void>; onClose: () => void; onNoCaqh: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(0);
  const read = async (files: File[]) => {
    if (!files.length || reading) return;
    setReading(files.length);
    await onFiles(files);
  };
  const keep = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); };
  return (
    <Modal label="Import CAQH PDFs" onClose={onClose} className="wide imp-modal">
      <div className="imp-body" onDragOver={keep} onDrop={(e) => { keep(e); void read([...e.dataTransfer.files]); }}>
        <div className="imp-title"><h2>Import CAQH PDFs</h2><button type="button" className="quiet" onClick={onNoCaqh}>No CAQH profile? Add them here</button></div>
        <ImportSteps steps={CAQH_STEPS} current={0} />
        <div className="imp-start-grid">
          <ImportGuide
            steps={[
              { title: 'Get the PDF from CAQH', text: <>Sign in to CAQH (now DataSpring). Open <b>Review &amp; Attest</b>, then <b>View Your Data Summary</b>. Print it, and choose <b>Save as PDF</b> as the printer.</> },
              { title: 'Choose the files here', text: 'One PDF per provider. You can pick many at once.' },
              { title: 'Check what was read', text: 'A new provider is listed by name. For a provider you already have, tick the changes you want.' },
              { title: 'Press Apply', text: 'The provider opens. Then add their location in the Locations card, so you can enroll payers.' },
            ]}
            notes={[
              'The same provider is never added twice. The app matches by NPI or CAQH ID.',
              'A filled Provider Application PDF from CAQH works too.',
              'A scanned or photographed page cannot be read.',
            ]} />
          <div className="imp-pick-file">
            <button type="button" className="primary" autoFocus disabled={!!reading} onClick={() => input.current?.click()}>Choose CAQH PDFs</button>
            <span className="hint" role="status">{reading ? `Reading ${reading} file${reading === 1 ? '' : 's'}…` : 'Or drop the files here'}</span>
            <input ref={input} type="file" accept="application/pdf" multiple hidden aria-label="CAQH PDFs"
              onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </div>
        </div>
        <div className="row-actions imp-actions">
          <span className="hint">The files stay on this computer. Nothing is saved until you press Apply.</span>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
