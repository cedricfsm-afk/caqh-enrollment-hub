import { withoutCaqh, type Provider } from '../../core/model/types';

/** Fields Phase 1 treats as required for a usable provider record. */
export const REQUIRED_FIELDS: Array<keyof Provider> = [
  'legal_last_name', 'legal_first_name', 'dob', 'individual_npi', 'caqh_id',
  'primary_license_number', 'primary_license_exp',
];

export function flaggedFields(p: Provider): Set<string> {
  const out = new Set<string>();
  for (const [f, c] of Object.entries(p.field_confidence ?? {})) if (c === 'missing' || c === 'uncertain') out.add(f);
  for (const f of REQUIRED_FIELDS) if (!String(p[f] ?? '').trim() && !(f === 'caqh_id' && withoutCaqh(p))) out.add(f);
  return out;
}

export const missingCount = (p: Provider): number => flaggedFields(p).size;
