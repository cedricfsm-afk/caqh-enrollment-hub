import { upsert } from '../../core/db/repo';
import { newId } from '../../core/model/id';
import type { Provider, WorkHistoryItem } from '../../core/model/types';
import { CardTitle } from '../../ui/topics';
import { PlusIcon } from '../../ui/icons';

const COLS: Array<[keyof WorkHistoryItem, string, string]> = [
  ['organization', 'Organization', 'text'], ['role', 'Role', 'text'],
  ['start_date', 'Start (YYYY-MM)', 'text'], ['end_date', 'End (YYYY-MM or Present)', 'text'],
  ['gap_explanation', 'Gap explanation', 'text'],
];

export function WorkHistoryEditor({ provider }: { provider: Provider }) {
  const save = (work_history: WorkHistoryItem[]) => void upsert('providers', { ...provider, work_history }, 'ui');
  const set = (i: number, k: keyof WorkHistoryItem, v: string) =>
    save(provider.work_history.map((w, j) => (j === i ? { ...w, [k]: v } : w)));
  return (
    <section className="card" aria-label="Work history">
      <CardTitle title="Work history" />
      <table>
        <thead><tr>{COLS.map(([, l]) => <th key={l}>{l}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {provider.work_history.map((w, i) => (
            <tr key={w.id}>
              {COLS.map(([k, l]) => (
                <td key={k}><input aria-label={`${l} ${i + 1}`} defaultValue={w[k]} onBlur={(e) => e.target.value !== w[k] && set(i, k, e.target.value)} /></td>
              ))}
              <td><button type="button" onClick={() => save(provider.work_history.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => save([...provider.work_history, {
        id: newId(), organization: '', role: '', start_date: '', end_date: '', gap_explanation: '',
      }])}><PlusIcon />Add work history</button>
    </section>
  );
}
