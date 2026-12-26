import { Component, useState, type ReactNode } from 'react';
import { ProblemReport } from './ProblemReport';
import { noteError } from './problem-report';

/** Without the remembered place, or a screen that can't open would come straight back. */
function reload() {
  window.history.replaceState(null, '');
  window.location.reload();
}

function ErrorScreen({ onBackup }: { /** Null when there is nothing it can save, e.g. while locked. */ onBackup: (() => Promise<void>) | null }) {
  const [state, setState] = useState<'' | 'busy' | 'saved' | 'failed'>('');
  return (
    <main className="gate-screen">
      <section className="gate error-screen" role="alert">
        <h1>Something went wrong</h1>
        <p>This screen stopped working. What you saved is still on this computer. The last thing you typed may not be saved.</p>
        <button type="button" className="primary" onClick={reload}>Reload</button>
        {onBackup && (
          <button type="button" disabled={state === 'busy'} onClick={() => { setState('busy'); onBackup().then(() => setState('saved'), () => setState('failed')); }}>
            {state === 'busy' ? 'Saving…' : 'Save a backup first'}</button>
        )}
        {state === 'saved' && <p role="status">Backup saved to your downloads. It opens with your passcode.</p>}
        {state === 'failed' && <p className="error">The backup could not be saved. Reload and try Data, then Export Encrypted Backup.</p>}
        <details>
          <summary>If it keeps happening</summary>
          <p>Send this report to the person who gave you ProviderKeep. It holds no names or numbers from your records.</p>
          <ProblemReport />
        </details>
      </section>
    </main>
  );
}

/** Shows a way out when a screen crashes. Without it the page goes blank. */
export class ErrorBoundary extends Component<{ children: ReactNode; backup?: () => (() => Promise<void>) | null }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { noteError(error); }
  render() {
    return this.state.failed ? <ErrorScreen onBackup={this.props.backup?.() ?? null} /> : this.props.children;
  }
}
