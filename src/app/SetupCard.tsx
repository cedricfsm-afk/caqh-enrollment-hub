import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '../db/db';
import { CheckIcon } from '../ui/icons';

const KEY = 'setup_card';
/** 'open' keeps the card up while the first data goes in; 'dismissed' hides it. Unset: shows only in an empty workspace. */
export const setSetupCard = (value: 'open' | 'dismissed') => db.meta.put({ key: KEY, value });

interface Props {
  onAddLocation: () => void;
  onSample: () => void;
  onImportPdfs: (files: File[]) => void;
  onImportEnrollments: () => void;
  onImportPayers: () => void;
}

/** Opens the file picker without a hidden input in the page. */
function pickPdfs(onFiles: (files: File[]) => void) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'file', accept: 'application/pdf', multiple: true });
  input.onchange = () => onFiles([...(input.files ?? [])]);
  input.click();
}

/** First-run steps. Each ticks itself off from the data that is really there. */
export function SetupCard(p: Props) {
  const s = useLiveQuery(async () => ({
    state: (await db.meta.get(KEY))?.value as string | undefined,
    location: (await db.locations.count()) > 0,
    provider: (await db.providers.count()) > 0,
    enrollment: (await db.enrollments.count()) > 0,
    payer: (await db.payers.filter((x) => x.is_custom).count()) > 0,
  }), []);
  const show = !!s && (s.state === 'open' || (!s.state && !s.location && !s.provider));
  const unset = show && !s.state;
  useEffect(() => { if (unset) void setSetupCard('open'); }, [unset]);
  if (!show) return null;
  const steps = [
    { done: s.location, title: 'Add a Facility/Group', hint: 'Or load made-up data to try the app first.', actions: [['Add Facility/Group', p.onAddLocation], ['Load sample data', p.onSample]] },
    { done: s.provider, title: 'Import CAQH PDFs', hint: 'One PDF per provider. You review everything before it is saved.', actions: [['Choose PDFs', () => pickPdfs(p.onImportPdfs)]] },
    { done: s.enrollment, title: 'Import existing enrollments (optional)', hint: 'From Excel, CSV or a pasted table.', actions: [['Import enrollments', p.onImportEnrollments]] },
    { done: s.payer, title: 'Add more payers (optional)', hint: '14 payers are already here.', actions: [['Add payers', p.onImportPayers]] },
  ] as const;
  const ready = s.location && s.provider;
  return (
    <section className={ready ? 'card setup-card ready' : 'card setup-card'} aria-label="Get started">
      <header>
        <h2>Get started</h2>
        <button type="button" onClick={() => void setSetupCard('dismissed')}>{ready ? 'Done' : 'Hide'}</button>
      </header>
      <ol>
        {steps.map((t, i) => (
          <li key={t.title} className={t.done ? 'done' : ''}>
            <span className="setup-mark" aria-hidden="true">{t.done ? <CheckIcon /> : i + 1}</span>
            <span className="setup-text"><b>{t.title}</b>{t.done && <span className="sr-only"> (done)</span>}<span className="hint">{t.hint}</span></span>
            {!t.done && <span className="setup-actions">{t.actions.map(([label, go]) => <button key={label} type="button" onClick={go}>{label}</button>)}</span>}
          </li>
        ))}
      </ol>
      <p className="hint">You can bring this back from Settings.</p>
    </section>
  );
}
