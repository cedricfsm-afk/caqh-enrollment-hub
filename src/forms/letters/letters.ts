import { locationName } from '../../core/model/names';
import { db } from '../../core/db/db';
import { daysWaiting, isApproved, isOpen, recredDue } from '../../credentialing/enrollments/lifecycle';
import { CAQH_ATTEST_DAYS } from '../../credentialing/expirations/items';
import { addDays, fmtDate } from '../../core/model/dates';
import type { Enrollment, Location, Payer, Provider } from '../../core/model/types';
import type { Letter, LetterId } from './templates';

export { LETTERS, type Letter, type LetterId } from './templates';

/** What a template can use, with the words shown when the record has nothing. */
export const FIELDS: Record<string, string> = {
  date: 'today', payer: 'payer', provider: 'provider name', npi: 'provider NPI', specialty: 'specialty', group: 'group name', location: 'facility name', address: 'service address', group_npi: 'group NPI', tax_id: 'tax ID',
  submitted: 'date submitted', reference: 'reference number', effective: 'effective date assigned', effective_requested: 'effective date requested', days_waiting: 'days waiting', last_day: 'last day', reason: 'reason',
  first_name: 'provider first name', contact_name: 'office contact', plans: 'plans covered', missing: 'what the payer asked for', renewal_due: 'renewal due date', caqh_due: 'CAQH due date',
  signer: 'your name', signer_title: 'your title', contact_phone: 'phone', contact_email: 'email',
};

export interface LetterFacts { provider: Provider | null; location: Location | null; payer: Payer | null; enrollment?: Enrollment; username: string; today: string }

function values({ provider: p, location: l, payer, enrollment: e, username, today }: LetterFacts): Record<string, string> {
  const day = (s: string | undefined) => (s ? fmtDate(s) : '');
  const waiting = e ? daysWaiting(e, today) : null;
  const renewal = e && payer ? recredDue(e, payer) : null;
  const attested = p?.caqh_last_attest_date ?? '';
  const group = l ? l.group_name || locationName(l) : '';
  return {
    date: fmtDate(today), payer: payer?.name ?? '',
    provider: p ? [[p.legal_first_name, p.legal_last_name].filter(Boolean).join(' '), p.degree].filter(Boolean).join(', ') : group,
    npi: p ? p.individual_npi : l?.group_npi ?? '', specialty: p?.primary_specialty ?? '', group, location: l ? locationName(l) : '',
    address: l ? [l.service_address_1, l.service_address_2, l.service_city, [l.service_state, l.service_zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '',
    group_npi: l?.group_npi ?? '', tax_id: l?.ein_tin ?? '',
    submitted: day(e?.date_submitted), reference: e?.tracking_ref_no ?? '', effective: day(e?.effective_date_actual), effective_requested: day(e?.effective_date_requested),
    days_waiting: waiting === null ? '' : String(waiting), last_day: day(p?.termination_date || l?.termination_date), reason: e?.termination_reason ?? '',
    first_name: p?.legal_first_name ?? '', contact_name: l?.office_manager_name ?? '', plans: (e?.plans ?? []).join(', '), missing: e?.missing_items_note ?? '',
    renewal_due: renewal ? `${fmtDate(renewal.date)}${renewal.estimated ? ' (estimate)' : ''}` : '', caqh_due: /^\d{4}-\d{2}-\d{2}$/.test(attested) ? fmtDate(addDays(attested, CAQH_ATTEST_DAYS)) : '',
    signer: l?.cred_contact_name || username, signer_title: l?.cred_contact_name ? l.cred_contact_title ?? '' : '', contact_phone: l?.cred_contact_phone || l?.service_phone || '', contact_email: l?.cred_contact_email || l?.service_email || '',
  };
}

/** Lines that are left out, not bracketed, when there is nothing to put on them. */
const OPTIONAL = /^(\{(signer_title|contact_phone|contact_email)\}|(Reference number|Group NPI|Tax ID|Plans): \{\w+\})$/;

/** The template with this record's details. What is not on file stays as [words in brackets] to type over. */
export function fillLetter(body: string, facts: LetterFacts): string {
  const v = values(facts);
  // With no provider the letter is about the group, so its name and NPI are not said twice.
  const lines = body.split('\n').filter((line) => facts.provider || !/^(Group|Group NPI): \{\w+\}$/.test(line));
  return lines.flatMap((line) => {
    if (OPTIONAL.test(line) && !v[/\{(\w+)\}/.exec(line)![1]]) return [];
    return [line.replace(/\{(\w+)\}/g, (all, k: string) => (k in FIELDS ? v[k] || `[${FIELDS[k]}]` : all)).replace(/^Provider: /, facts.provider ? 'Provider: ' : 'Group: ')];
  }).join('\n');
}

/** What still has to be typed. */
export const blanks = (text: string): string[] => [...new Set([...text.matchAll(/\[([^\]\n]+)\]/g)].map((m) => m[1]))];

/** An email's subject line apart from its message. A letter has no subject. */
export function splitSubject(text: string): { subject: string; message: string } {
  const m = /^Subject:[ \t]*(.*)\n+/.exec(text);
  return m ? { subject: m[1].trim(), message: text.slice(m[0].length) } : { subject: '', message: text };
}

/** Why this message may not be true yet, from where the enrollment stands. '' = it fits, or there is nothing to go by. */
export function mismatch(l: Pick<Letter, 'when'>, e: Enrollment | undefined, payer: Payer | null): string {
  if (!l.when || !payer) return '';
  if (!e) return `There is no ${payer.name} enrollment on file for this provider at this facility.`;
  const ok = l.when === 'approved' ? isApproved(e) && e.enrollment_action !== 'Termination' : l.when === 'denied' ? e.status === 'Denied'
    : l.when === 'info' ? e.status === 'Info Needed' : l.when === 'contract' ? e.status === 'Contract Sent' : isOpen(e);
  return ok ? '' : `Check before you send: the ${payer.name} request on file (${e.enrollment_action}) has the status ${e.status}.`;
}

/** The user's own wording, by letter. Letters not in it use the app's. */
export const LETTERS_KEY = 'letter_templates';
export const loadLetterEdits = async (): Promise<Record<string, string>> => ((await db.meta.get(LETTERS_KEY))?.value as Record<string, string> | undefined) ?? {};
export async function saveLetterEdit(id: LetterId, body: string | null): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadLetterEdits();
    if (body === null) delete cur[id]; else cur[id] = body;
    await db.meta.put({ key: LETTERS_KEY, value: cur });
  });
}
