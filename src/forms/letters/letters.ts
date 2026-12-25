import { locationName } from '../../core/model/names';
import { db } from '../../core/db/db';
import { daysWaiting } from '../../credentialing/enrollments/lifecycle';
import { fmtDate } from '../../core/model/dates';
import type { Enrollment, Location, Payer, Provider } from '../../core/model/types';

export type LetterId = 'follow_up' | 'effective' | 'denial' | 'termination';
export interface Letter { id: LetterId; label: string; body: string }

const TOP = `{date}

{payer}
Provider Enrollment and Credentialing

`;
const ABOUT = `Provider: {provider}
NPI: {npi}
Group: {group}
Group NPI: {group_npi}
Tax ID: {tax_id}
Service address: {address}`;
const END = `Sincerely,


{signer}
{signer_title}
{group}
{contact_phone}
{contact_email}`;

export const LETTERS: Letter[] = [
  { id: 'follow_up', label: 'Follow-Up on an Application', body: `${TOP}Re: Status of enrollment application

${ABOUT}
Date submitted: {submitted}
Reference number: {reference}

To whom it may concern:

We sent the enrollment application above on {submitted} and have not received a decision. Please tell us:

1. The current status of the application.
2. Whether anything is missing, and where to send it.
3. When we can expect a decision.
4. The effective date that will be assigned.

Please answer by phone or email, using the contact below.

${END}` },
  { id: 'effective', label: 'Earlier Effective Date Request', body: `${TOP}Re: Request to change the effective date

${ABOUT}
Reference number: {reference}
Effective date assigned: {effective}
Effective date requested: {effective_requested}

To whom it may concern:

The provider above was approved with an effective date of {effective}. We ask you to change it to {effective_requested}.

We submitted the application on {submitted}. We need the earlier date because:

[why, for example visits already provided to members]

Please confirm the new effective date in writing. A copy of our proof of submission can be sent on request.

${END}` },
  { id: 'denial', label: 'Appeal of a Denial', body: `${TOP}Re: Request to reconsider a denied application

${ABOUT}
Date submitted: {submitted}
Reference number: {reference}

To whom it may concern:

We ask you to reconsider the denial of the application above. The reason we were given is:

[reason in the denial letter]

We disagree, or have corrected the problem, as follows:

[what is wrong with the denial, or what was fixed]

The documents that support this request are attached. Please review the application again and send us your decision in writing. If you uphold the denial, please tell us the exact reason and the next level of appeal.

${END}` },
  { id: 'termination', label: 'Notice of Termination', body: `${TOP}Re: Notice of termination

${ABOUT}
Last day at this group: {last_day}

To whom it may concern:

Please end the participation of the provider above under our group and Tax ID as of {last_day}. Reason: {reason}

Please take the provider off our roster and out of your directory for this address, and stop payments to our Tax ID for visits after that day. Claims for visits on or before that day should be processed as usual.

Please confirm in writing once this is done.

${END}` },
];

/** What a template can use, with the words shown when the record has nothing. */
export const FIELDS: Record<string, string> = {
  date: 'today', payer: 'payer', provider: 'provider name', npi: 'provider NPI', specialty: 'specialty', group: 'group name', location: 'facility name', address: 'service address', group_npi: 'group NPI', tax_id: 'tax ID',
  submitted: 'date submitted', reference: 'reference number', effective: 'effective date assigned', effective_requested: 'effective date requested', days_waiting: 'days waiting', last_day: 'last day', reason: 'reason',
  signer: 'your name', signer_title: 'your title', contact_phone: 'phone', contact_email: 'email',
};

export interface LetterFacts { provider: Provider | null; location: Location | null; payer: Payer | null; enrollment?: Enrollment; username: string; today: string }

function values({ provider: p, location: l, payer, enrollment: e, username, today }: LetterFacts): Record<string, string> {
  const day = (s: string | undefined) => (s ? fmtDate(s) : '');
  const waiting = e ? daysWaiting(e, today) : null;
  const group = l ? l.group_name || locationName(l) : '';
  return {
    date: fmtDate(today), payer: payer?.name ?? '',
    provider: p ? [[p.legal_first_name, p.legal_last_name].filter(Boolean).join(' '), p.degree].filter(Boolean).join(', ') : group,
    npi: p ? p.individual_npi : l?.group_npi ?? '', specialty: p?.primary_specialty ?? '', group, location: l ? locationName(l) : '',
    address: l ? [l.service_address_1, l.service_address_2, l.service_city, [l.service_state, l.service_zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '',
    group_npi: l?.group_npi ?? '', tax_id: l?.ein_tin ?? '',
    submitted: day(e?.date_submitted), reference: e?.tracking_ref_no ?? '', effective: day(e?.effective_date_actual), effective_requested: day(e?.effective_date_requested),
    days_waiting: waiting === null ? '' : String(waiting), last_day: day(p?.termination_date || l?.termination_date), reason: e?.termination_reason ?? '',
    signer: l?.cred_contact_name || username, signer_title: l?.cred_contact_name ? l.cred_contact_title ?? '' : '', contact_phone: l?.cred_contact_phone || l?.service_phone || '', contact_email: l?.cred_contact_email || l?.service_email || '',
  };
}

/** Lines that are left out, not bracketed, when there is nothing to put on them. */
const OPTIONAL = /^(\{(signer_title|contact_phone|contact_email)\}|(Reference number|Group NPI|Tax ID): \{\w+\})$/;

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
