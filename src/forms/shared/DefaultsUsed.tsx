import { locationName, providerName } from '../../core/model/names';
import { defaultsUsed } from '../../core/model/defaults';
import { CLEAN_ANSWER, QUESTION_NOS, defaultAnswers } from '../../core/model/disclosures';
import type { Location, Provider } from '../../core/model/types';
import { locationFieldLabel, providerFieldLabel } from '../../core/model/fields';

const SHOWN = 5;

/** Lists the unconfirmed defaults a form or export is about to print. Shows nothing when there are none. */
export function DefaultsUsed({ keys, rows }: { keys: string[]; rows: Array<{ provider: Provider | null; location: Location | null }> }) {
  const used = defaultsUsed(keys, rows, { provider: providerName, location: locationName });
  // Only the questions this form asks. "Any Yes" stands on all of them.
  const asked = keys.includes('caqh.q.any_yes') ? QUESTION_NOS : QUESTION_NOS.filter((no) => keys.includes(`caqh.q.${no}`));
  const open = !asked.length ? [] : [...new Map(rows.flatMap((r): [string, Provider][] => (r.provider ? [[r.provider.provider_id, r.provider]] : []))).values()]
    .map((p) => ({ who: providerName(p), n: defaultAnswers(p.caqh_profile ?? {}).filter((no) => asked.includes(no)).length })).filter((x) => x.n);
  if (!used.length && !open.length) return null;
  return (
    <div role="note" aria-label="Defaults used" className="pdf-warn defaults-used">
      <b>These values are app defaults that nobody has confirmed. The payer will read them as your statement.</b>
      <ul>
        {used.map((u) => {
          const [kind, field] = u.key.split('.');
          return (
            <li key={u.key}>{kind === 'provider' ? providerFieldLabel(field) : locationFieldLabel(field)}: {u.value}{' '}
              ({u.who.slice(0, SHOWN).join('; ')}{u.who.length > SHOWN ? ` and ${u.who.length - SHOWN} more` : ''})</li>
          );
        })}
        {open.length > 0 && <li>Disclosure questions: {CLEAN_ANSWER}{' '}
          ({open.slice(0, SHOWN).map((x) => `${x.who}, ${x.n} not reviewed`).join('; ')}{open.length > SHOWN ? ` and ${open.length - SHOWN} more` : ''})</li>}
      </ul>
      <span>Confirm or change them in Provider Info or Facility Info.</span>
    </div>
  );
}
