import { useLiveQuery } from 'dexie-react-hooks';
import { useId, useState, type FormEvent } from 'react';
import { db } from '../../core/db/db';
import type { Enrollment, Payer } from '../../core/model/types';
import { DocFiles } from '../../credentialing/documents/DocFiles';
import { WELCOME_LETTER, lettersOf } from '../../credentialing/documents/store';
import { isApproved, isInNetwork } from '../../credentialing/enrollments/lifecycle';
import { addPlans, otherPlans, readPlans } from '../../credentialing/enrollments/plans';
import { patchEnrollment } from '../../credentialing/enrollments/store';

/** What the payer sends once it says yes: its welcome letter, and the plans the provider is in. Hidden until then. */
export function WelcomeAndPlans({ payer, e }: { payer: Payer; e: Enrollment }) {
  const listId = useId();
  const letters = (useLiveQuery(() => lettersOf(e.provider_id), [e.provider_id]) ?? [])
    .filter((f) => f.enrollment!.location_id === e.location_id && f.enrollment!.payer_id === e.payer_id);
  const withPayer = useLiveQuery(() => db.enrollments.where('payer_id').equals(e.payer_id).toArray(), [e.payer_id]) ?? [];
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const plans = e.plans ?? [];
  if (!isApproved(e) && !isInNetwork(e) && !letters.length && !plans.length) return null;
  const others = otherPlans(e, withPayer);
  const add = (names: string[]) => void patchEnrollment(e, (cur) => ({ ...cur, plans: addPlans(cur.plans, names) }));
  const addTyped = () => {
    const names = readPlans(typed);
    if (!names.length) return;
    add(names);
    setTyped('');
  };
  const submit = (ev: FormEvent) => { ev.preventDefault(); addTyped(); };
  return (
    <section aria-label={`${payer.name} welcome letter and plans`}>
      <h3 className="detail-head">Welcome letter and plans</h3>
      <div className="letter-row">
        <span>Welcome letter</span>
        <DocFiles owner={{ owner_type: 'provider', owner_id: e.provider_id, enrollment: { location_id: e.location_id, payer_id: e.payer_id } }}
          doc={WELCOME_LETTER} files={letters} onProblem={setProblem} />
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      {plans.length > 0 && (
        <ul className="plans" aria-label="Plans covered">
          {plans.map((p) => (
            <li key={p}>{p}<button type="button" className="quiet" aria-label={`Remove plan ${p}`} title="Remove"
              onClick={() => void patchEnrollment(e, (cur) => ({ ...cur, plans: (cur.plans ?? []).filter((x) => x !== p) }))}>×</button></li>
          ))}
        </ul>
      )}
      <form className="detail-row" onSubmit={submit}>
        <label>Plans covered<input value={typed} list={listId} placeholder="e.g. HMO, Choice POS II" onChange={(ev) => setTyped(ev.target.value)} onBlur={addTyped} /></label>
        <datalist id={listId}>{others.all.map((p) => <option key={p} value={p} />)}</datalist>
        <button type="submit" disabled={!readPlans(typed).length}>Add plan</button>
        {others.here.length > 0 && <button type="button" className="quiet" title={others.here.join(', ')} onClick={() => add(others.here)}>
          Add {others.here.length} used by others here</button>}
        <span className="hint">Put a comma between several.</span>
      </form>
    </section>
  );
}
