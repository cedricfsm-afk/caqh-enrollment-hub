import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '../core/db/db';
import { CheckIcon } from '../ui/icons';

const KEY = 'setup_card';
/** 'open' keeps the card up while the first data goes in; 'dismissed' hides it. Unset: shows only in an empty workspace. */
export const setSetupCard = (value: 'open' | 'dismissed') => db.meta.put({ key: KEY, value });

interface Props {
  onAddLocation: () => void;
  onImportLocations: () => void;
  onSample: () => void;
  onImportPdfs: () => void;
  onAddProvider: () => void;
  onImportProviders: () => void;
  onImportEnrollments: () => void;
  onImportPayers: () => void;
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
    { done: s.location, title: 'Add a Facility/Group', hint: 'Type one in, or import a list. Or load made-up data to try the app first.', actions: [['Add Facility/Group', p.onAddLocation], ['Import facilities', p.onImportLocations], ['Load sample data', p.onSample]] },
    { done: s.provider, title: 'Add your providers', hint: 'From CAQH PDFs. For providers without CAQH, type one in or import a list.', actions: [['Import PDFs', p.onImportPdfs], ['Type one in', p.onAddProvider], ['Import a list', p.onImportProviders]] },
    { done: s.enrollment, title: 'Import existing enrollments (optional)', hint: 'From Excel, CSV or a pasted table.', actions: [['Import enrollments', p.onImportEnrollments]] },
    { done: s.payer, title: 'Add more payers (optional)', hint: '14 payers are already here.', actions: [['Add payers', p.onImportPayers]] },
  ] as const;
  const ready = s.location && s.provider;
  return (
    <section className={ready ? 'card setup-card ready' : 'card setup-card'} aria-label="Get started">
      <header>
        <h2>Get started</h2>
        <button type="button" title="You can bring this back from Settings." onClick={() => void setSetupCard('dismissed')}>{ready ? 'Done' : 'Hide'}</button>
      </header>
      <ol>
        {steps.map((t, i) => (
          <li key={t.title} className={t.done ? 'done' : ''}>
            <span className="setup-mark" aria-hidden="true">{t.done ? <CheckIcon /> : i + 1}</span>
            <span className="setup-text"><b>{t.done ? t.title.replace(' (optional)', '') : t.title}</b>{t.done && <span className="sr-only"> (done)</span>}<span className="hint">{t.hint}</span></span>
            {!t.done && <span className="setup-actions">{t.actions.map(([label, go]) => <button key={label} type="button" onClick={go}>{label}</button>)}</span>}
          </li>
        ))}
      </ol>
      {!ready && <p className="hint">You can bring this back from Settings.</p>}
    </section>
  );
}
