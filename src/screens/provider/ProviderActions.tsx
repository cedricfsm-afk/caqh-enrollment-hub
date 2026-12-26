import { useState } from 'react';
import { deleteProvider, upsert } from '../../core/db/repo';
import { fmtDate } from '../../core/model/dates';
import { isTerminated, type Provider } from '../../core/model/types';
import { Disclosure } from '../../ui/Disclosure';
import { Modal } from '../../ui/Modal';
import { terminateProvider } from '../shared/terminate';
import { TerminateForm } from '../shared/TerminateForm';

const name = (p: Provider) => [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'this provider';

/** Terminate (soft: status + date, hidden from active rosters) or Delete (hard, logged so it can be undone). */
export function ProviderActions({ provider, onDeleted, onLogins }: { provider: Provider; onDeleted?: () => void; onLogins?: () => void }) {
  const [mode, setMode] = useState<null | 'terminate' | 'delete'>(null);
  const terminated = isTerminated(provider);
  return (
    <div className="provider-actions">
      {onLogins && <button type="button" onClick={onLogins}>Logins</button>}
      {terminated && <span className="badge bad" data-testid="terminated-badge">Terminated {fmtDate(provider.termination_date ?? '')}</span>}
      {terminated && <button type="button" onClick={() => void upsert('providers', { ...provider, status: 'Active', termination_date: '' }, 'ui')}>Reactivate</button>}
      <Disclosure label="More">
        {!terminated && <button type="button" onClick={() => setMode('terminate')}>Terminate</button>}
        <button type="button" className="danger-quiet" onClick={() => setMode('delete')}>Delete</button>
      </Disclosure>
      {mode === 'terminate' && (
        <TerminateForm scope={{ kind: 'provider', id: provider.provider_id }} name={name(provider)} onCancel={() => setMode(null)}
          hint="Hidden from active rosters unless you choose to show terminated providers."
          onTerminate={(date, picked, reason) => { void terminateProvider(provider, date, picked, reason); setMode(null); }} />
      )}
      {mode === 'delete' && (
        <Modal label="Delete provider" onClose={() => setMode(null)}>
          <h2>Delete {name(provider)}?</h2>
          <p>This removes the provider and their location assignments, payer enrollments, saved logins and files.
            A snapshot is saved in the Audit Log, so you can undo it there with Revert.</p>
          <p className="hint">To keep the record but take it off rosters, use Terminate instead.</p>
          <div className="row-actions">
            <button type="button" onClick={() => setMode(null)}>Cancel</button>
            <button type="button" className="danger" onClick={() => { void deleteProvider(provider.provider_id).then(() => onDeleted?.()); setMode(null); }}>
              Delete permanently
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
