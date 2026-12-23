import type { Location, Provider } from '../model/types';
import { locationName } from '../export/roster';
import { REPORT_COLUMNS, type Report, type ReportScope } from './status';

/** full = the whole report; needs = only what the client still owes. */
export type EmailKind = 'full' | 'needs';
export interface Recipient { id: string; label: string; name: string; email: string }
export type Block = { kind: 'p'; text: string } | { kind: 'h'; text: string } | { kind: 'list'; items: string[] } | { kind: 'table'; head: string[]; rows: string[][] };

/** People on file who would get this report. */
export function recipients(scope: ReportScope, providers: Provider[], locations: Location[], assignments: Array<{ provider_id: string; location_id: string }>): Recipient[] {
  const out: Recipient[] = [];
  const add = (id: string, role: string, name = '', email = '') => {
    if ((name.trim() || email.trim()) && !out.some((r) => r.name === name.trim() && r.email === email.trim())) out.push({ id, label: `${role}: ${name.trim() || email.trim()}`, name: name.trim(), email: email.trim() });
  };
  if (scope.kind === 'provider') {
    const p = providers.find((x) => x.provider_id === scope.id);
    if (p) add('provider', 'Provider', [p.legal_first_name, p.legal_last_name].filter(Boolean).join(' '), p.caqh_profile?.email);
  }
  const at = scope.kind === 'location' ? [scope.id] : assignments.filter((a) => a.provider_id === scope.id).map((a) => a.location_id);
  for (const l of locations.filter((x) => at.includes(x.location_id))) {
    const where = scope.kind === 'provider' ? `, ${locationName(l)}` : '';
    add(`om-${l.location_id}`, `Office manager${where}`, l.office_manager_name, l.office_manager_email);
    add(`cc-${l.location_id}`, `Credentialing contact${where}`, l.cred_contact_name, l.cred_contact_email);
  }
  return out;
}

export const needCount = (r: Report): number => r.groupNeeds.length + r.sections.reduce((n, s) => n + s.needs.length, 0);

export const emailSubject = (r: Report, kind: EmailKind): string =>
  (kind === 'full' ? `Enrollment status for ${r.title}, ${r.date}` : `Items needed for ${r.title}, ${r.date}`);

/** The message as plain blocks, so the preview, the pasted table and the plain text always say the same. */
export function emailBlocks(r: Report, kind: EmailKind, name: string, sameLocation: boolean): Block[] {
  const out: Block[] = [{ kind: 'p', text: name.trim() ? `Hello ${name.trim()},` : 'Hello,' }];
  const any = needCount(r) > 0;
  if (kind === 'full') {
    out.push({ kind: 'p', text: `Here is where each payer enrollment for ${r.title} stands as of ${r.date}.` });
    const counts = r.counts.filter((c) => c.n).map((c) => `${c.label}: ${c.n}`).join('  |  ');
    if (counts) out.push({ kind: 'p', text: counts });
  } else out.push({ kind: 'p', text: any ? `To keep the enrollments for ${r.title} moving, we need the items below.` : `Nothing is needed for ${r.title} right now.` });
  // An email is narrow: leave out the location when it is the same on every line, and columns with nothing in them.
  const cols = REPORT_COLUMNS.map((_, i) => i).filter((i) => !(i === 1 && sameLocation) && r.sections.some((s) => s.rows.some((x) => x[i])));
  for (const s of r.sections) {
    if (kind === 'full' ? !s.rows.length && !s.needs.length : !s.needs.length) continue;
    out.push({ kind: 'h', text: s.name });
    if (kind === 'full' && s.rows.length) out.push({ kind: 'table', head: cols.map((i) => REPORT_COLUMNS[i]), rows: s.rows.map((x) => cols.map((i) => x[i])) });
    if (s.needs.length) {
      if (kind === 'full') out.push({ kind: 'p', text: 'What we need from you:' });
      out.push({ kind: 'list', items: s.needs });
    }
  }
  if (r.groupNeeds.length) out.push({ kind: 'h', text: 'For the group' }, { kind: 'list', items: r.groupNeeds });
  if (any) out.push({ kind: 'p', text: 'Please send clear copies of the current documents when you can. Let us know if anything has already been renewed.' });
  // Attesting is something the provider does online, not a paper to send.
  if (r.sections.some((s) => s.needs.some((n) => n.startsWith('CAQH Attestation')))) out.push({ kind: 'p', text: 'For CAQH Attestation, please sign in to CAQH (now DataSpring) and re-attest.' });
  out.push({ kind: 'p', text: 'Thank you.' });
  return out;
}

export function emailText(blocks: Block[]): string {
  return blocks.map((b) => (b.kind === 'p' ? b.text
    : b.kind === 'h' ? b.text.toUpperCase()
    : b.kind === 'list' ? b.items.map((i) => `- ${i}`).join('\n')
    : b.rows.map((r) => `- ${r[0]}: ${r.slice(1).flatMap((c, i) => (c ? [`${b.head[i + 1]} ${c}`] : [])).join('; ')}`).join('\n'))).join('\n\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const CELL = 'border:1px solid #cfd5cf;padding:5px 8px;text-align:left;vertical-align:top;font-size:13px';
/** Styles sit on each tag: mail apps drop style sheets. */
export function emailHtml(blocks: Block[]): string {
  const body = blocks.map((b) => (b.kind === 'p' ? `<p style="margin:0 0 12px">${esc(b.text)}</p>`
    : b.kind === 'h' ? `<p style="margin:16px 0 6px;font-weight:bold">${esc(b.text)}</p>`
    : b.kind === 'list' ? `<ul style="margin:0 0 12px;padding-left:22px">${b.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`
    : `<table style="border-collapse:collapse;margin:0 0 12px"><thead><tr>${b.head.map((h) => `<th style="${CELL};background:#eef0e8">${esc(h)}</th>`).join('')}</tr></thead><tbody>${
      b.rows.map((r) => `<tr>${r.map((c) => `<td style="${CELL}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1c2422">${body}</div>`;
}
