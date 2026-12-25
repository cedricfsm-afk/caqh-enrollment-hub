import { useState, type FormEvent } from 'react';
import { CLAIMS_QUESTION, CLEAN_ANSWER, DISCLOSURE_GROUPS, QUESTION_NOS, adverseAction, answerFor, answeredCount, defaultAnswers, unexplained } from '../../core/model/disclosures';
import type { CaqhProfile, Provider, YesNo } from '../../core/model/types';
import { Modal } from '../../ui/Modal';
import { CardTitle } from '../../ui/topics';
import { confirmDiscard, useUnsaved } from '../../ui/unsaved';
import { patchProfile } from './ApplicationLists';

type Answers = CaqhProfile['disclosures'];
type Notes = Record<string, string>;
const list = (nos: string[]) => (nos.length > 1 ? `${nos.slice(0, -1).join(', ')} and ${nos.at(-1)}` : nos[0]);

function DisclosuresDialog({ provider: p, onClose }: { provider: Provider; onClose: () => void }) {
  const was = { a: p.caqh_profile?.disclosures ?? {}, n: p.caqh_profile?.disclosure_notes ?? {} };
  const [a, setA] = useState<Answers>(was.a);
  const [n, setN] = useState<Notes>(was.n);
  useUnsaved(JSON.stringify([a, n]) !== JSON.stringify([was.a, was.n]));
  const close = () => { if (confirmDiscard()) onClose(); };
  const answer = (no: string, v: YesNo) => setA((c) => { const next = { ...c }; if (v) next[no] = v; else delete next[no]; return next; });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = { disclosures: a, disclosure_notes: n };
    await patchProfile(p.provider_id, () => next, (_, cur) => {
      // Follow the answers, but leave a hand-set value alone while too few questions are answered to tell.
      const now = adverseAction(next), before = adverseAction({ disclosures: cur.caqh_profile?.disclosures });
      if (now) return { adverse_action_disclosed: now };
      return before && cur.adverse_action_disclosed === before ? { adverse_action_disclosed: '' } : {};
    });
    onClose();
  }
  const waiting = defaultAnswers({ disclosures: a });
  const confirm = (nos: string[]) => setA((c) => ({ ...c, ...Object.fromEntries(nos.map((no) => [no, CLEAN_ANSWER])) }));
  return (
    <Modal label="Disclosure questions" onClose={close} className="wide form-modal disclosures" onSubmit={(e) => void submit(e)}>
      <div className="jump-head">
        <h2>Disclosure questions</h2>
        <p className="hint">Each question starts on &quot;{CLEAN_ANSWER}&quot;, the clean-record answer, and is marked Default until you confirm or change it. The provider signs for these, so check with them. Wording and numbers follow the Texas standard application. Match the wording on another form before you rely on the number.</p>
      </div>
      {DISCLOSURE_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3>{g.title}</h3>
          {g.questions.map(([no, text]) => (
            <fieldset key={no} className={a[no] ? 'ask' : 'ask is-default'}>
              <legend className="sr-only">Question {no}</legend>
              <span className="ask-no" aria-hidden="true">{no}</span>
              <p id={`ask-${no}`}>{text}</p>
              <span className="ask-pick">
                {(['Yes', 'No'] as const).map((v) => (
                  <label key={v} className="inline"><input type="radio" name={`ask-${no}`} aria-describedby={`ask-${no}`} checked={answerFor({ disclosures: a }, no) === v} onChange={() => answer(no, v)} />{v}</label>
                ))}
                <span className="ask-state">{a[no]
                  ? <button type="button" className="quiet" aria-label={`Reset question ${no}`} onClick={() => answer(no, '')}>Reset</button>
                  : <><span className="badge warn">Default</span><button type="button" className="quiet" aria-label={`Confirm question ${no}`} onClick={() => confirm([no])}>Confirm</button></>}</span>
              </span>
              {a[no] === 'Yes' && (no === CLAIMS_QUESTION
                ? <p className="hint ask-why">Forms ask for the details of each claim on a separate page. Fill that page in by hand.</p>
                : <label className="ask-why">What happened<textarea rows={2} aria-label={`Explanation for question ${no}`} value={n[no] ?? ''} placeholder="Dates, what happened, and how it ended" onChange={(e) => setN((c) => ({ ...c, [no]: e.target.value }))} /></label>)}
            </fieldset>
          ))}
        </section>
      ))}
      <div className="row-actions form-foot">
        <span className="hint" role="status">{waiting.length ? `${waiting.length} of ${QUESTION_NOS.length} still on the default` : `All ${QUESTION_NOS.length} reviewed`}</span>
        {waiting.length > 0 && <button type="button" onClick={() => confirm(waiting)}>Confirm all defaults</button>}
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary">Save answers</button>
      </div>
    </Modal>
  );
}

/** Yes/no history questions every long application asks. A CAQH import fills them; otherwise they are typed here. */
export function DisclosuresCard({ provider: p }: { provider: Provider }) {
  const [open, setOpen] = useState(false);
  const c = p.caqh_profile ?? {};
  const done = answeredCount(c), left = QUESTION_NOS.length - done;
  const yes = QUESTION_NOS.filter((no) => p.caqh_profile?.disclosures?.[no] === 'Yes');
  const todo = unexplained(c);
  return (
    <section className="card" aria-label="Disclosure questions">
      <CardTitle title="Disclosure questions" />
      <p className="hint">{!done ? `Malpractice claims, license actions, criminal history and similar. ${QUESTION_NOS.length} yes/no questions, all set to ${CLEAN_ANSWER} by default.`
        : `${left ? `${done} of ${QUESTION_NOS.length} reviewed.` : `All ${QUESTION_NOS.length} reviewed.`} ${yes.length ? `Yes to question${yes.length > 1 ? 's' : ''} ${list(yes)}.` : 'No Yes answers.'}`}</p>
      {left > 0 && <p className="ask-open"><span className="badge warn">{left} default &quot;{CLEAN_ANSWER}&quot; answer{left === 1 ? '' : 's'} not reviewed</span> Forms will print {left === 1 ? 'it' : 'them'}.</p>}
      {todo.length > 0 && <p className="warning">Question{todo.length > 1 ? 's' : ''} {list(todo)} still need{todo.length > 1 ? '' : 's'} an explanation.</p>}
      <button type="button" onClick={() => setOpen(true)}>{left ? 'Review answers' : 'Edit answers'}</button>
      {open && <DisclosuresDialog provider={p} onClose={() => setOpen(false)} />}
    </section>
  );
}
