import { lazy, Suspense, useState } from 'react';
import { RosterExport } from '../../forms/roster/RosterExport';
import { usePicks } from '../../forms/shared/picks';

// PDF and Excel form tools pull in pdf-lib and JSZip: load them only when opened.
const PdfFormFiller = lazy(() => import('../../forms/pdf/PdfFormFiller').then((m) => ({ default: m.PdfFormFiller })));
const SheetFormFiller = lazy(() => import('../../forms/sheet/SheetFormFiller').then((m) => ({ default: m.SheetFormFiller })));
// The form list is long too.
const FormFinder = lazy(() => import('../../forms/finder/FormFinder').then((m) => ({ default: m.FormFinder })));

const PacketBuilder = lazy(() => import('../../forms/packet/PacketBuilder').then((m) => ({ default: m.PacketBuilder })));

const LetterWriter = lazy(() => import('../../forms/letters/LetterWriter').then((m) => ({ default: m.LetterWriter })));

// Makes PDFs and Excel files too.
const StatusReport = lazy(() => import('../../forms/report/StatusReport').then((m) => ({ default: m.StatusReport })));

export type FormChoice = 'report' | 'pdf' | 'sheet' | 'roster' | 'find' | 'packet' | 'letters';

export const FORM_CHOICES: { id: FormChoice; label: string; hint: string }[] = [
  { id: 'find', label: 'Find a Form', hint: 'Get the form a payer uses to join its network, then fill it here.' },
  { id: 'pdf', label: 'PDF Forms', hint: 'Fill a PDF the payer sent you.' },
  { id: 'sheet', label: 'Payer Spreadsheets', hint: 'Fill an Excel or CSV file the payer sent you.' },
  { id: 'packet', label: 'Packet', hint: 'Put forms and documents for a payer into one PDF.' },
  { id: 'letters', label: 'Letters & Emails', hint: 'Letters and emails, filled from your records.' },
  { id: 'roster', label: 'Roster Export', hint: 'Build a roster from your own data, one layout per payer.' },
  { id: 'report', label: 'Status Report', hint: 'Show a client where every enrollment stands.' },
];

/** The choices as the work goes: fill a form, send it, report on it. */
const GROUPS: FormChoice[][] = [['find', 'pdf', 'sheet'], ['packet', 'letters', 'roster'], ['report']];

/** Everything that makes a file for a payer. A choice stays mounted once opened, so its work survives switching. */
export function FormsHub({ active = true, choice, onChoice, onFix, closeSignal }: { /** False while another screen covers it. */ active?: boolean; choice: FormChoice; onChoice: (c: FormChoice) => void; onFix: () => void; closeSignal: number }) {
  const [opened, setOpened] = useState<FormChoice[]>([choice]);
  if (!opened.includes(choice)) setOpened([...opened, choice]);
  const picks = usePicks();
  return (
    <section className="forms-hub" aria-label="Forms & Exports">
      <header className="hub-head">
        <h2>Forms &amp; Exports</h2>
        <div className="seg-groups" role="group" aria-label="What to make">
          {GROUPS.map((ids) => (
            <div key={ids[0]} className="seg">
              {FORM_CHOICES.filter((c) => ids.includes(c.id)).map((c) => (
                <button key={c.id} type="button" aria-pressed={choice === c.id} onClick={() => onChoice(c.id)}>{c.label}</button>
              ))}
            </div>
          ))}
        </div>
        <span className="hint">{FORM_CHOICES.find((c) => c.id === choice)!.hint}</span>
      </header>
      {opened.map((c) => (
        <div key={c} className="hub-panel" hidden={c !== choice}>
          <Suspense fallback={<p className="empty" role="status">Loading…</p>}>
            {c === 'pdf' ? <PdfFormFiller picks={picks} />
              : c === 'sheet' ? <SheetFormFiller picks={picks} />
              : c === 'packet' ? <PacketBuilder picks={picks} />
              : c === 'letters' ? <LetterWriter picks={picks} />
              : c === 'report' ? <StatusReport />
              : c === 'find' ? <FormFinder onFill={onChoice} />
              : <RosterExport active={active && c === choice} onFix={onFix} closeSignal={closeSignal} />}
          </Suspense>
        </div>
      ))}
    </section>
  );
}
