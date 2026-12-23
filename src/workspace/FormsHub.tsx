import { lazy, Suspense, useState } from 'react';
import { RosterExport } from '../export/RosterExport';
import { ArtIcon } from '../ui/topics';
import { usePicks } from './picks';

// PDF and Excel form tools pull in pdf-lib and JSZip: load them only when opened.
const PdfFormFiller = lazy(() => import('../pdfform/PdfFormFiller').then((m) => ({ default: m.PdfFormFiller })));
const SheetFormFiller = lazy(() => import('../sheetform/SheetFormFiller').then((m) => ({ default: m.SheetFormFiller })));
// The form list is long too.
const FormFinder = lazy(() => import('../formlib/FormFinder').then((m) => ({ default: m.FormFinder })));

// Makes PDFs and Excel files too.
const StatusReport = lazy(() => import('../report/StatusReport').then((m) => ({ default: m.StatusReport })));

type Choice = 'report' | 'pdf' | 'sheet' | 'roster' | 'find';
const CHOICES: { id: Choice; label: string; hint: string; icon: 'file' | 'sheet' | 'people' | 'search' | 'chart' }[] = [
  { id: 'pdf', label: 'PDF Forms', hint: 'Fill a PDF the payer sent you.', icon: 'file' },
  { id: 'sheet', label: 'Payer Spreadsheets', hint: 'Fill an Excel or CSV file the payer sent you.', icon: 'sheet' },
  { id: 'roster', label: 'Roster Export', hint: 'Build a roster from your own data, one layout per payer.', icon: 'people' },
  { id: 'find', label: 'Find a Form', hint: 'Get the form a payer uses to join its network, then fill it here.', icon: 'search' },
  { id: 'report', label: 'Status Report', hint: 'Show a client where every enrollment stands.', icon: 'chart' },
];

/** Everything that makes a file for a payer. A choice stays mounted once opened, so its work survives switching. */
export function FormsHub({ onFix, closeSignal }: { onFix: () => void; closeSignal: number }) {
  const [choice, setChoice] = useState<Choice>('pdf');
  const [opened, setOpened] = useState<Choice[]>(['pdf']);
  const picks = usePicks();
  const show = (c: Choice) => {
    setChoice(c);
    setOpened((cur) => (cur.includes(c) ? cur : [...cur, c]));
  };
  return (
    <section className="forms-hub" aria-label="Forms & Exports">
      <header className="hub-head">
        <h2>Forms &amp; Exports</h2>
        <div className="seg" role="group" aria-label="What to make">
          {CHOICES.map((c) => (
            <button key={c.id} type="button" aria-pressed={choice === c.id} onClick={() => show(c.id)}><ArtIcon name={c.icon} />{c.label}</button>
          ))}
        </div>
        <span className="hint">{CHOICES.find((c) => c.id === choice)!.hint}</span>
      </header>
      {opened.map((c) => (
        <div key={c} className="hub-panel" hidden={c !== choice}>
          <Suspense fallback={<p className="empty" role="status">Loading…</p>}>
            {c === 'pdf' ? <PdfFormFiller picks={picks} />
              : c === 'sheet' ? <SheetFormFiller picks={picks} />
              : c === 'report' ? <StatusReport />
              : c === 'find' ? <FormFinder onFill={show} />
              : <RosterExport onFix={onFix} closeSignal={closeSignal} />}
          </Suspense>
        </div>
      ))}
    </section>
  );
}
