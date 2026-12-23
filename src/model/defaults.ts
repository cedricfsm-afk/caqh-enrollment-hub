import { FILL_DEFAULTS, LOCATION_DEFAULTS, PROVIDER_DEFAULTS } from './factories';
import type { Location, Provider } from './types';

export type ProviderDefault = keyof typeof PROVIDER_DEFAULTS;
export type LocationDefault = keyof typeof LOCATION_DEFAULTS;

const text = (v: unknown): string => (Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v ?? '')).trim();
/** What forms and exports write for this field while it is blank. */
export const defaultText = (key: string): string => FILL_DEFAULTS[key] ?? '';
const usesDefault = (key: string, v: unknown): boolean => !text(v) || text(v) === defaultText(key);

/** The value was filled in by the app and nobody has confirmed, edited or imported it. */
export function isProviderDefault(p: Provider, field: string): field is ProviderDefault {
  if (!(field in PROVIDER_DEFAULTS)) return false;
  const c = p.field_confidence?.[field];
  return (!c || c === 'missing') && usesDefault(`provider.${field}`, p[field as ProviderDefault]);
}
export const isLocationDefault = (l: Location, field: string): field is LocationDefault =>
  field in LOCATION_DEFAULTS && !(l.confirmed_defaults ?? []).includes(field) && usesDefault(`location.${field}`, l[field as LocationDefault]);

/** The record with this default confirmed. A blank field takes the default value, so what is confirmed is also what shows. */
export function confirmLocationDefault(l: Location, field: LocationDefault): Location {
  const value = text(l[field]) ? l[field] : LOCATION_DEFAULTS[field];
  return { ...l, [field]: Array.isArray(value) ? [...value] : value, confirmed_defaults: [...new Set([...(l.confirmed_defaults ?? []), field])] };
}
export const providerDefaultValue = (field: ProviderDefault): unknown => {
  const v = PROVIDER_DEFAULTS[field];
  return Array.isArray(v) ? [...v] : v;
};

/** Mapped sources that print a defaulted field under another key. */
const SAME_AS: Record<string, string> = { 'location.ada': 'location.handicap_accessible' };

export interface UsedDefault { key: string; value: string; who: string[] }

/** The unconfirmed defaults a form or export would print, each with the providers or locations it stands for. */
export function defaultsUsed(keys: Iterable<string>, rows: Array<{ provider: Provider | null; location: Location | null }>,
  names: { provider: (p: Provider) => string; location: (l: Location) => string }): UsedDefault[] {
  const out = new Map<string, Set<string>>();
  for (const key of new Set([...keys].map((k) => SAME_AS[k] ?? k))) {
    if (!(key in FILL_DEFAULTS)) continue;
    const field = key.slice(key.indexOf('.') + 1);
    for (const { provider, location } of rows) {
      const who = key.startsWith('provider.')
        ? !!provider && isProviderDefault(provider, field) && names.provider(provider)
        : !!location && isLocationDefault(location, field) && names.location(location);
      if (who) out.set(key, (out.get(key) ?? new Set()).add(who));
    }
  }
  return [...out].map(([key, who]) => ({ key, value: defaultText(key), who: [...who] }));
}
