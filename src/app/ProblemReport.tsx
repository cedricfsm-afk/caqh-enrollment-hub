import { useEffect, useRef, useState } from 'react';
import { CopyButton } from '../ui/CopyButton';
import { downloadText } from '../ui/download';
import { problemReport } from './problem-report';

/** Shows the whole report before anyone sends it. The app itself sends nothing. */
export function ProblemReport() {
  const [text, setText] = useState('');
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    let alive = true;
    void problemReport().then((t) => { if (alive) setText(t); });
    return () => { alive = false; };
  }, []);
  return (
    <>
      <pre ref={box} className="report-text" aria-label="Problem report" tabIndex={0}>{text}</pre>
      <div className="row-actions">
        <CopyButton label="problem report" value={text} selectTarget={() => box.current} />
        <button type="button" disabled={!text} onClick={() => downloadText(text, 'providerkeep-problem-report.txt', 'text/plain')}>Save as a file</button>
      </div>
    </>
  );
}
