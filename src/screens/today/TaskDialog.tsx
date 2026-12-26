import { useState, type FormEvent } from 'react';
import { newId } from '../../core/model/id';
import { providerName } from '../../core/model/names';
import { isTerminated, type Provider } from '../../core/model/types';
import { removeOwnTask, saveOwnTask, type OwnTask } from '../../credentialing/tasks/own';
import { DateInput } from '../../ui/DateInput';
import { Modal } from '../../ui/Modal';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';

/** Add or change a task of the user's own. */
export function TaskDialog({ task, providers, onClose }: { task: OwnTask | null; providers: Provider[]; onClose: () => void }) {
  const [text, setText] = useState(task?.text ?? '');
  const [due, setDue] = useState(task?.due ?? '');
  const [who, setWho] = useState(task?.provider_id ?? '');
  useUnsaved(text !== (task?.text ?? '') || due !== (task?.due ?? '') || who !== (task?.provider_id ?? ''));
  const close = () => { if (confirmDiscard()) onClose(); };
  const choices = providers.filter((p) => !isTerminated(p) || p.provider_id === who).map((p) => ({ id: p.provider_id, name: providerName(p) })).sort((a, b) => a.name.localeCompare(b.name));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void saveOwnTask({ id: task?.id ?? newId(), text: text.trim(), due, ...(who ? { provider_id: who } : {}) }).then(onClose);
  };
  const title = task ? 'Edit task' : 'Add a task';
  return (
    <Modal label={title} onClose={close} onSubmit={submit}>
      <h2>{title}</h2>
      <label>What needs doing<input value={text} required placeholder="e.g. Ask for the new lease" onChange={(e) => setText(e.target.value)} /></label>
      <div className="grid beside">
        <label>Due<DateInput value={due} onChange={setDue} /></label>
        <label>Provider<select value={who} onChange={(e) => setWho(e.target.value)}><option value="">None</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </div>
      <p className="hint">No date means now. Tasks you add stay on this computer and in your backups. They are not sent to HQ.</p>
      <div className="row-actions">
        {task && <button type="button" className="danger-quiet start" onClick={() => void removeOwnTask(task.id).then(onClose)}>Delete task</button>}
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!text.trim()}>Save task</button>
      </div>
    </Modal>
  );
}
