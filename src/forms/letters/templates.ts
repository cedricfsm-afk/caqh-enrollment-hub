/*
 * The wording of every letter and email. An email starts with its "Subject:" line. Words in { } come from the
 * record (see FIELDS in letters.ts); words in [ ] are for the user to type. Users can edit each one in the app.
 */
export type LetterId = string;
/** Who a message goes to. Payers get letters; the rest get emails. */
export type Audience = 'payer' | 'provider' | 'office' | 'other';
export const AUDIENCES: Array<{ id: Audience; label: string }> = [
  { id: 'provider', label: 'To the provider' }, { id: 'office', label: 'To the office or client' },
  { id: 'payer', label: 'To the payer' }, { id: 'other', label: 'To someone else' },
];
export interface Letter {
  id: LetterId; to: Audience; label: string; body: string;
  /** Where the enrollment must stand for the message to be true. The user is told when it does not. */
  when?: 'approved' | 'denied' | 'open' | 'info' | 'contract';
  /** Makes no sense for a facility alone. Emails always need a provider. */
  provider?: boolean;
}
export const isEmail = (l: Pick<Letter, 'to'>): boolean => l.to !== 'payer';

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


const PAYER: Letter[] = [
  { to: 'payer', id: 'follow_up', label: 'Follow-Up on an Application', body: `${TOP}Re: Status of enrollment application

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
  { to: 'payer', id: 'effective', label: 'Earlier Effective Date Request', body: `${TOP}Re: Request to change the effective date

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
  { to: 'payer', id: 'denial', label: 'Appeal of a Denial', body: `${TOP}Re: Request to reconsider a denied application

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
  { to: 'payer', id: 'termination', label: 'Notice of Termination', body: `${TOP}Re: Notice of termination

${ABOUT}
Last day at this group: {last_day}

To whom it may concern:

Please end the participation of the provider above under our group and Tax ID as of {last_day}. Reason: {reason}

Please take the provider off our roster and out of your directory for this address, and stop payments to our Tax ID for visits after that day. Claims for visits on or before that day should be processed as usual.

Please confirm in writing once this is done.

${END}` },
  { to: 'payer', id: 'change', label: 'Change of Information', body: `${TOP}Re: Change of information

${ABOUT}

To whom it may concern:

Please update your records for the provider or group above:

What changed: [address, phone, name, Tax ID, ownership or other]
Old information: [old]
New information: [new]
Date of the change: [date]

Please update your payment system and your provider directory, and confirm in writing once this is done. Supporting documents are attached.

${END}` },
  { to: 'payer', id: 'add_provider', label: 'Add a Provider to Our Group', provider: true, body: `${TOP}Re: Request to add a provider to our group

${ABOUT}
Specialty: {specialty}
Start date requested: {effective_requested}

To whom it may concern:

Please add the provider above to our group agreement at this address as of {effective_requested}. The application and supporting documents are attached.

Please tell us if anything else is needed, and confirm the effective date in writing.

${END}` },
  { to: 'payer', id: 'join', label: 'Request to Join the Network', body: `${TOP}Re: Request to join your network

${ABOUT}
Specialty: {specialty}

To whom it may concern:

We would like to join your network at the address above. Please send us the application, the agreement and the fee schedule, and tell us which plans are open.

If your network is closed for this specialty or area, please consider an exception:

[why members need this provider, for example long waits or a service nobody nearby offers]

${END}` },
  { to: 'payer', id: 'info_reply', label: 'Answer to a Request for Information', when: 'info', body: `${TOP}Re: Information you asked for

${ABOUT}
Date submitted: {submitted}
Reference number: {reference}

To whom it may concern:

You asked for more information about the application above. We attach:

[list of documents or answers]

Please confirm that the application is now complete, and tell us when we can expect a decision.

${END}` },
  { to: 'payer', id: 'directory', label: 'Directory Correction', body: `${TOP}Re: Correction to your provider directory

${ABOUT}

To whom it may concern:

Your directory has wrong information for the listing above.

What it says now: [wrong information]
What it should say: [right information]

Please correct it and confirm in writing.

${END}` },
  { to: 'payer', id: 'confirm', label: 'Request for Written Approval', when: 'approved', body: `${TOP}Re: Written confirmation of participation

${ABOUT}
Reference number: {reference}
Effective date: {effective}

To whom it may concern:

We understand that the provider above is approved as of {effective}, but we have not received the approval letter. Please send us written confirmation with:

1. The effective date.
2. The plans covered.
3. The provider ID to use, if there is one.

${END}` },
  { to: 'payer', id: 'withdraw', label: 'Withdrawal of an Application', when: 'open', body: `${TOP}Re: Withdrawal of an application

${ABOUT}
Date submitted: {submitted}
Reference number: {reference}

To whom it may concern:

Please withdraw the application above. We no longer wish to go ahead because:

[reason]

Please confirm in writing that the application is closed and was not denied.

${END}` },
];

const HELLO = 'Hello {first_name},';
const HI = 'Hello {contact_name},';
const BYE = `Thank you,

{signer}
{signer_title}
{contact_phone}
{contact_email}`;

const PROVIDER: Letter[] = [
  { to: 'provider', id: 'p_welcome', label: 'Welcome, What We Need to Start', body: `Subject: Starting your credentialing with {group}

${HELLO}

Welcome. We will handle your insurance enrollment for {group}. To start, please send clear copies of:

- State license, and DEA certificate if you have one
- Current malpractice insurance certificate
- Photo ID
- CV with the month and year for each job, and a reason for any gap
- Board certificate and diploma, if they apply

Please also check that your CAQH profile is complete and that we are allowed to see it. Most payers need several weeks to a few months, so the sooner we have everything, the sooner you can see their members.

${BYE}` },
  { to: 'provider', id: 'p_sent', label: 'Application Sent', when: 'open', body: `Subject: Your {payer} application was sent

${HELLO}

We sent your enrollment application to {payer} on {submitted} for {location}.
Reference number: {reference}

We will follow up with the payer and let you know the result. Please do not see their members as in network until we confirm your effective date. If {payer} contacts you directly, please send us what they say.

${BYE}` },
  { to: 'provider', id: 'p_waiting', label: 'Still Waiting on the Payer', when: 'open', body: `Subject: Update on your {payer} application

${HELLO}

Your {payer} application is still with the payer. It was sent on {submitted}, {days_waiting} days ago.

Latest answer from the payer: [what they told us]

Nothing is needed from you right now. We will keep following up and will write again when we have news.

${BYE}` },
  { to: 'provider', id: 'p_info', label: 'Payer Needs More Information', when: 'info', body: `Subject: {payer} needs something from you

${HELLO}

{payer} is reviewing your application and asked for:

{missing}

Please send it by [date]. The payer may close the application if this is late, and we would have to start again.

${BYE}` },
  { to: 'provider', id: 'p_contract', label: 'Contract Ready to Sign', when: 'contract', body: `Subject: Please sign your {payer} agreement

${HELLO}

{payer} sent the agreement for {group}. Please read it, sign it where marked, and return it by [date].

You are not in network until the payer has the signed agreement and gives us an effective date.

${BYE}` },
  { to: 'provider', id: 'p_approved', label: 'You Are In Network', when: 'approved', body: `Subject: You are in network with {payer}

${HELLO}

Good news. {payer} approved your enrollment.

Effective date: {effective}
Location: {location}
Plans: {plans}
Reference number: {reference}

You can see {payer} members as in network for visits on or after {effective}, at this location only. Visits before that date may not be paid as in network.

${BYE}` },
  { to: 'provider', id: 'p_denied', label: 'Application Not Approved', when: 'denied', body: `Subject: {payer} did not approve your application

${HELLO}

{payer} did not approve your enrollment for {location}. The reason they gave is:

[reason in the denial letter]

What happens next: [appeal, fix and apply again, or wait until a date]

What we need from you: [documents or answers, or nothing for now]

Please do not see their members as in network for now. Call or write if you would like to talk it through.

${BYE}` },
  { to: 'provider', id: 'p_updated', label: 'Your Information Was Updated', body: `Subject: Your information with {payer} was updated

${HELLO}

{payer} confirmed this change to your record:

What changed: [address, name, phone, specialty or other]
New information: [new]
Date it takes effect: [date]

Nothing else is needed from you. Please tell us if you see anything wrong.

${BYE}` },
  { to: 'provider', id: 'p_renew', label: 'Renewal Is Due', body: `Subject: Your {payer} renewal is due

${HELLO}

It is time to renew your enrollment with {payer}.
Due date: {renewal_due}

Please check that your CAQH profile is up to date and attested, and send us any document that has changed since last time. If the renewal is late, the payer may end your participation.

${BYE}` },
  { to: 'provider', id: 'p_renewed', label: 'Renewal Approved', when: 'approved', body: `Subject: Your {payer} renewal is approved

${HELLO}

{payer} approved your renewal for {location}. You stay in network with no change for your patients.
Next renewal: {renewal_due}

${BYE}` },
  { to: 'provider', id: 'p_expiring', label: 'Document About to Expire', body: `Subject: Please renew your [document]

${HELLO}

Your [document] expires on [date]. Please renew it and send us a copy as soon as you have it.

If it expires, payers can stop your claims or end your participation. If you have already renewed it, just send us the new copy.

${BYE}` },
  { to: 'provider', id: 'p_caqh', label: 'CAQH Needs Your Attestation', body: `Subject: Please re-attest your CAQH profile

${HELLO}

Your CAQH profile needs to be attested again by {caqh_due}. Payers cannot finish your applications without it.

1. Sign in to CAQH (now DataSpring).
2. Check your license, insurance, addresses and work history.
3. Attest that everything is correct.

It usually takes a few minutes. Please tell us when it is done.

${BYE}` },
  { to: 'provider', id: 'p_ended', label: 'Participation Ended', body: `Subject: Your participation with {payer} ended

${HELLO}

Your participation with {payer} at {location} ended.

Last day in network: {last_day}
Reason: {reason}

Please do not see their members as in network at this location after that day. Visits up to and including that day can still be billed.

${BYE}` },
];

const OFFICE: Letter[] = [
  { to: 'office', id: 'o_approved', label: 'Provider Is Ready to Bill', when: 'approved', body: `Subject: {provider} is in network with {payer}

${HI}

{payer} approved {provider} for {location}.

Effective date: {effective}
Provider NPI: {npi}
Group NPI: {group_npi}
Plans: {plans}

You can book and bill {payer} members for visits on or after {effective}. Please check that your billing system has the same NPI and group.

${BYE}` },
  { to: 'office', id: 'o_hold', label: 'Please Hold Claims', body: `Subject: Hold {payer} claims for {provider}

${HI}

Please hold {payer} claims for {provider} at {location} for now.

Reason: [not approved yet, license renewal, record being corrected or other]

We will write as soon as the claims can go out. Please keep the timely filing limit in mind and tell us if any claim is close to it.

${BYE}` },
  { to: 'office', id: 'o_denied', label: 'Application Not Approved', when: 'denied', body: `Subject: {payer} did not approve {provider}

${HI}

{payer} did not approve {provider} for {location}.

Reason: [reason in the denial letter]
Next step: [appeal, fix and apply again, or wait until a date]

Please do not book {payer} members with this provider as in network until we confirm an effective date.

${BYE}` },
  { to: 'office', id: 'o_updated', label: 'Information Was Updated', body: `Subject: {payer} updated the record for {provider}

${HI}

{payer} confirmed this change for {provider} at {location}:

What changed: [address, name, phone, Tax ID or other]
New information: [new]
Date it takes effect: [date]

Please make the same change in your scheduling and billing systems.

${BYE}` },
  { to: 'office', id: 'o_leaving', label: 'Provider Is Leaving', body: `Subject: {provider} leaves on {last_day}

${HI}

{provider} leaves {location}. The last day is {last_day}.

We are telling the payers. Please move visits booked after that day to another provider who is in network, and send out claims for earlier visits as usual.

${BYE}` },
];

const OTHER: Letter[] = [
  { to: 'other', id: 'x_reference', label: 'Peer Reference Request', body: `Subject: Reference for {provider}

Hello [name of the reference],

{provider} listed you as a professional reference for an application with {group}. Please answer by [date]:

1. How do you know the provider, and for how long?
2. How would you describe their clinical skill and judgment?
3. How do they work with patients and colleagues?
4. Do you know of any problem that could affect patient care?
5. Would you recommend them?

Your answers are used only for credentialing.

${BYE}` },
  { to: 'other', id: 'x_work', label: 'Work or Privileges Check', body: `Subject: Verification for {provider}

Hello [name or department],

{provider} told us that they work or worked with you, or hold privileges with you. Please confirm:

1. Start and end dates.
2. Position or type of privileges.
3. Whether they are, or left, in good standing.

A signed release from the provider is attached. A reply by [date] would help us.

${BYE}` },
  { to: 'other', id: 'x_insurance', label: 'Insurance Certificate Request', body: `Subject: Certificate of insurance for {provider}

Hello [name of the insurance company or agent],

Please send us the current malpractice insurance certificate for {provider}, with the policy number, the start and end dates and the coverage limits. Please list this certificate holder:

{group}
{address}

If you can, please also send the claims history for the last 5 years. A signed release from the provider is attached.

${BYE}` },
];

export const LETTERS: Letter[] = [...PROVIDER, ...OFFICE, ...PAYER, ...OTHER];
