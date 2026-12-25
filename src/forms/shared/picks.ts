import { useState } from 'react';

/** Providers and locations ticked for filling a form. Shared by PDF Forms and Payer Spreadsheets. */
export interface Picks {
  providerIds: string[];
  setProviderIds: (update: (cur: string[]) => string[]) => void;
  locationIds: string[];
  setLocationIds: (update: (cur: string[]) => string[]) => void;
}

export function usePicks(): Picks {
  const [providerIds, setProviderIds] = useState<string[]>([]);
  const [locationIds, setLocationIds] = useState<string[]>([]);
  return { providerIds, setProviderIds, locationIds, setLocationIds };
}
