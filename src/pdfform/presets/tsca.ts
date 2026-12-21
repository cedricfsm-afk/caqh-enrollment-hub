import type { Mapping, PdfFieldInfo } from '../pdf';
import { TSCA_MAPPING } from './tsca-map';

export const TSCA_NAME = 'Texas Standardized Credentialing Application (TSCA)';

/** Fields only the TSCA has; most must be present to treat a form as the TSCA. */
const MARKERS = [
  'TYPE OF PROFESSIONAL', 'GROUPCORPORATE NAME AS IT APPEARS ON IRS W9', 'DEA Number:', 'DPS Number:', '1 NAMETITLE',
  'NAME OF CURRENT MALPRACTICE INSURANCE CARRIER OR SELF-INSURED ENTITY', 'CURRENT PRACTICE/EMPLOYER NAME', 'Gap explanation',
];

/** True when the uploaded form is the Texas Standardized Credentialing Application. */
export function isTsca(fields: PdfFieldInfo[]): boolean {
  const names = new Set(fields.map((f) => f.name));
  return MARKERS.filter((m) => names.has(m)).length >= 6;
}

/**
 * The built-in TSCA mapping for the fields this copy of the form has. Fields left out on purpose:
 * the full SSN (never auto-mapped), signature/initials, the plan or hospital being applied to,
 * and questions CAQH does not answer (practice type, services on site, staff certifications, claims detail).
 */
export function tscaMapping(fields: PdfFieldInfo[]): Mapping {
  const out: Mapping = {};
  for (const f of fields) if (TSCA_MAPPING[f.name]) out[f.name] = TSCA_MAPPING[f.name];
  return out;
}
