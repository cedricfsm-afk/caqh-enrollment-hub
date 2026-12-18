import type { Location, Provider } from '../model/types';

export function ProviderPanel({ provider }: { provider: Provider; locations: Location[] }) {
  return <section aria-label="Provider details"><h2>{provider.legal_last_name}</h2></section>;
}
