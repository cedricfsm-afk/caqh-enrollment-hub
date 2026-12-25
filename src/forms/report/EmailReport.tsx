import { copyKeys } from '../../ui/device';
import { useMemo, useRef, useState } from 'react';
import { CopyButton } from '../../ui/CopyButton';
import { Modal } from '../../ui/Modal';
import { emailBlocks, emailHtml, emailSubject, emailText, needCount, type EmailKind, type Recipient } from './email';
import type { Report } from './status';

/** The report as a ready message. The app sends nothing: the user copies it into their own mail. */
export function EmailReport({ report, people, sameLocation, onPdf, onClose }: {
  /** Built with what is still needed. */
  report: Report;
  people: Recipient[];
  sameLocation: boolean;
  onPdf: () => Promise<string>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<EmailKind>('full');
  const [who, setWho] = useState(people[0]?.id ?? '');
  const [name, setName] = useState(people[0]?.name ?? '');
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const subjectBox = useRef<HTMLInputElement>(null);
  const blocks = useMemo(() => emailBlocks(report, kind, name, sameLocation), [report, kind, name, sameLocation]);
  const subject = emailSubject(report, kind);
  const to = people.find((p) => p.id === who);

  const copy = async () => {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([emailHtml(blocks)], { type: 'text/html' }), 'text/plain': new Blob([emailText(blocks)], { type: 'text/plain' }),
        })]);
      } else await navigator.clipboard.writeText(emailText(blocks));
      setMsg('Copied. Paste it into your email.');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(box.current!);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      setMsg(`Clipboard blocked. The message is selected: press ${copyKeys()}.`);
    }
  };

  return (
    <Modal label="Email report" className="wide email-report" onClose={onClose}>
      <h2>Email report</h2>
      <div className="seg" role="group" aria-label="What to send">
        <button type="button" aria-pressed={kind === 'full'} onClick={() => { setKind('full'); setMsg(''); }}>Full status</button>
        <button type="button" aria-pressed={kind === 'needs'} onClick={() => { setKind('needs'); setMsg(''); }}>Follow-up: items needed ({needCount(report)})</button>
      </div>
      <div className="email-fields">
        {people.length > 0 && (
          <label>Send to<select value={who} onChange={(e) => { setWho(e.target.value); setName(people.find((p) => p.id === e.target.value)?.name ?? ''); setMsg(''); }}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}<option value="">Someone else</option></select></label>
        )}
        <label>Greeting name<input value={name} onChange={(e) => { setName(e.target.value); setMsg(''); }} /></label>
        {to && <div className="email-line"><span>Address</span>{to.email ? <CopyButton label="email address" value={to.email} /> : <span className="hint">None on file</span>}</div>}
        <div className="email-line"><span>Subject</span><input ref={subjectBox} aria-label="Subject" readOnly value={subject} /><CopyButton label="subject" value={subject} selectTarget={() => subjectBox.current} /></div>
      </div>
      <div ref={box} className="email-preview" role="region" aria-label="Message preview" tabIndex={0}>
        {blocks.map((b, i) => (b.kind === 'p' ? <p key={i}>{b.text}</p>
          : b.kind === 'h' ? <p key={i}><b>{b.text}</b></p>
          : b.kind === 'list' ? <ul key={i}>{b.items.map((x) => <li key={x}>{x}</li>)}</ul>
          : <table key={i}><thead><tr>{b.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table>))}
      </div>
      <div className="row-actions">
        <span className="hint" role="status">{msg || 'Nothing is sent from this app. Paste the message into your own email.'}</span>
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" onClick={() => void onPdf().then(setMsg)}>Download PDF to attach</button>
        <button type="button" className="primary" onClick={() => void copy()}>Copy message</button>
      </div>
    </Modal>
  );
}
