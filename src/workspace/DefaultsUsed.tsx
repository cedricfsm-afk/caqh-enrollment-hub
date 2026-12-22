import { defaultsUsed } from '../model/defaults';
import type { Location, Provider } from '../model/types';
import { locationName, providerName } from '../export/roster';
import { locationFieldLabel, providerFieldLabel } from './fields';

const SHOWN = 5;

/** Lists the unconfirmed defaults a form or export is about to print. Shows nothing when there are none. */
export function DefaultsUsed({ keys, rows }: { keys: string[]; rows: Array<{ provider: Provider; location: Location | null }> }) {
  const used = defaultsUsed(keys, rows, { provider: providerName, location: locationName });
  if (!used.length) return null;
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
      </ul>
      <span>Confirm or change them in Provider Info or Facility Info.</span>
    </div>
  );
}
