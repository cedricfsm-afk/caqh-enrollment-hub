import type { Block } from '../../files/block-pdf';
import { NPI_REGISTRY_URL } from '../../core/model/links';
import { cdsList, deaList, licensesOf } from '../../core/model/credentials';
import { fmtDate } from '../../core/model/dates';
import type { Provider, Verification } from '../../core/model/types';
import { daysUntil } from '../readiness/engine';

/** Older checks are flagged. Set from NCQA's 2025 limit for health plans; a plan may ask for less. */
export const FRESH_DAYS = 120;
export interface VerifyItem {
  id: string;
  label: string;
  /** Who can confirm it. Only a suggestion: the user types what they used. */
  source: string;
  /** Opened only on a click. Nothing about the provider goes with it. */
  url?: string;
}
const NURSYS = 'https://www.ncsbn.org/nursys';
const ABMS = 'https://www.abms.org/verify-certification/';
const isNurse = (type: string, degree: string) => /\b(RN|LVN|LPN|APRN|APN|NP|CNS|CRNA|CNM|FNP|PMHNP)\b/i.test(`${type} ${degree}`);

/** What a credentialing file must show was checked at the source, from what is on this provider's record. */
export function verifyItems(p: Provider): VerifyItem[] {
  const id = (kind: string, state: string, number: string) => `${kind}|${state}|${number.trim().toUpperCase()}`;
  const out: VerifyItem[] = [];
  if (p.individual_npi.trim()) out.push({ id: `npi|${p.individual_npi.trim()}`, label: `NPI ${p.individual_npi.trim()}`, source: 'NPI Registry', url: NPI_REGISTRY_URL });
  for (const l of licensesOf(p)) out.push({ id: id('license', l.state, l.number), label: `${l.state} license ${l.number}`.trim(), ...(isNurse(l.type, l.main ? p.degree : '') ? { source: 'Nursys', url: NURSYS } : { source: `${l.state || 'State'} licensing board` }) });
  for (const d of deaList(p)) out.push({ id: id('dea', d.state, d.number), label: `DEA ${d.number}${d.state ? ` (${d.state})` : ''}`, source: 'DEA Diversion Control' });
  for (const d of cdsList(p).filter((x) => x.number.trim())) out.push({ id: id('cds', d.state, d.number), label: `${d.state} drug registration ${d.number}`.trim(), source: `${d.state || 'State'} registration lookup` });
  if (p.board_certified === 'Yes' || p.board_name.trim()) out.push({ id: `board|${p.board_name.trim().toUpperCase()}`, label: `Board certification${p.board_name.trim() ? `, ${p.board_name.trim()}` : ''}`, source: p.board_name.trim() || 'Certifying board', url: ABMS });
  if (p.malpractice_carrier.trim() || p.malpractice_policy_no.trim()) out.push({ id: `malpractice|${p.malpractice_policy_no.trim().toUpperCase()}`, label: `Malpractice${p.malpractice_policy_no.trim() ? ` policy ${p.malpractice_policy_no.trim()}` : ''}`, source: p.malpractice_carrier.trim() || 'Insurance carrier' });
  out.push({ id: 'education', label: 'Education and training', source: p.medical_school.trim() || 'School or program' });
  out.push({ id: 'work', label: 'Work history', source: 'Application or CV' });
  return out;
}

/** Newest first; of two on one day, the one added last. */
export const sortChecks = (v: Verification[]): Verification[] => v.map((x, n) => ({ x, n })).sort((a, b) => b.x.verified_on.localeCompare(a.x.verified_on) || a.n - b.n).map((i) => i.x);
export const latestCheck = (p: Provider, itemId: string): Verification | undefined => sortChecks(p.verifications ?? []).find((v) => v.item === itemId);

export type CheckState = 'none' | 'fresh' | 'old' | 'problem';
export function checkState(v: Verification | undefined, today: string): { state: CheckState; text: string } {
  if (!v) return { state: 'none', text: 'Not checked yet' };
  if (v.result === 'Problem found') return { state: 'problem', text: 'Problem found' };
  const age = Math.max(0, daysUntil(today, v.verified_on));
  return age > FRESH_DAYS ? { state: 'old', text: `Check again, ${age} days old` } : { state: 'fresh', text: age === 0 ? 'Checked today' : `Checked ${age} day${age === 1 ? '' : 's'} ago` };
}

/** The log for an auditor or a payer: every check, newest first, and what has none. */
export function logBlocks(p: Provider, name: string, today: string): Block[] {
  const checks = sortChecks(p.verifications ?? []);
  const open = verifyItems(p).filter((i) => !checks.some((c) => c.item === i.id));
  return [
    { kind: 'h', text: `Verification log: ${name}` },
    { kind: 'p', text: [p.individual_npi && `NPI ${p.individual_npi}`, `As of ${fmtDate(today)}`].filter(Boolean).join('  |  ') },
    { kind: 'table', head: ['Checked on', 'What', 'Source', 'Result', 'Checked by', 'Note'], rows: checks.map((c) => [fmtDate(c.verified_on), c.label, c.source, c.result, c.by, c.note]) },
    ...(open.length ? [{ kind: 'h' as const, text: 'Not checked yet' }, { kind: 'list' as const, items: open.map((i) => i.label) }] : []),
  ];
}
