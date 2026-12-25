import type { Location, Provider } from './types';

/** How a provider and a place are named on every screen, form and export. */
export const providerName = (p: Provider): string =>
  [p.legal_last_name, p.legal_first_name].filter(Boolean).join(', ') || 'Unnamed provider';
export const locationName = (l: Location): string => l.service_location_name || l.group_name || 'Untitled location';
