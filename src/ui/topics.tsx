import type { ReactNode } from 'react';
import { Icon } from './icons';

/** One symbol per subject, in the theme color. Section labels only, never list items, so screens stay calm. */
const ART = {
  person: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-3.8 3.3-6 7-6s6.4 2.2 7 6" /></>,
  id: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="11" r="2" /><path d="M5.5 16c.5-1.5 1.5-2 3-2s2.5.5 3 2M14.5 10H18M14.5 14H18" /></>,
  license: <><rect x="4" y="4" width="16" height="12" rx="2" /><path d="M8 8h8M8 11h3" /><circle cx="15.5" cy="14.5" r="2.5" /><path d="m14 17-.5 4 2-1.2 2 1.2-.5-4" /></>,
  cap: <><path d="m3 9 9-4 9 4-9 4z" /><path d="M7 11v4.5c1.3 1.3 3 2 5 2s3.7-.7 5-2V11M21 9v5" /></>,
  shield: <><path d="M12 3.5 5 6v5.5c0 4.2 2.8 7.3 7 9 4.2-1.7 7-4.8 7-9V6z" /><path d="m9 12 2.2 2.2L15.2 10" /></>,
  landmark: <path d="M4 9.5 12 4l8 5.5zM6 9.5V17M10 9.5V17M14 9.5V17M18 9.5V17M4 20h16M5 17h14" />,
  book: <path d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2zM12 6.5v13" />,
  building: <path d="M5 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M15 9h3a1 1 0 0 1 1 1v10M3 20h18M8.5 8h3M8.5 12h3M8.5 16h3" />,
  pen: <path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3" />,
  pin: <><path d="M12 21c4.5-4.7 6.5-8 6.5-11a6.5 6.5 0 0 0-13 0c0 3 2 6.3 6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  card: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18M7 14.5h4" /></>,
  door: <path d="M6 20V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15M4 20h16M14.5 12v.5" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  phone: <path d="M6.5 4h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z" />,
  file: <path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5zM14 3.5v4h4M9 12.5h6M9 16h4" />,
  sheet: <><rect x="4" y="4.5" width="16" height="15" rx="2" /><path d="M4 9.5h16M4 14.5h16M10 9.5v10" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>,
  tag: <><path d="M4 4.5h7.5L20 13l-7 7-8.5-8.5z" /><path d="M8 8.5v.1" /></>,
  briefcase: <><rect x="3.5" y="7.5" width="17" height="12" rx="2" /><path d="M9 7.5V5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3.5 13h17" /></>,
  hospital: <path d="M5 20V6a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 6v14M3 20h18M12 8v6M9 11h6" />,
  people: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19c.4-3.2 2.5-5 5.5-5s5.1 1.8 5.5 5M15.5 6.2a3 3 0 0 1 0 5.6M17.5 14.5c1.7.8 2.7 2.3 3 4.5" /></>,
  key: <><circle cx="8" cy="15.5" r="4" /><path d="m11 12.5 8-8M16 7.5l2.5 2.5M13.5 10l1.5 1.5" /></>,
} as const;
type Art = keyof typeof ART;

const TITLES = {
  'Identity': 'person',
  'IDs & CAQH': 'id',
  'Contact': 'phone',
  'Main license & DEA': 'license',
  'Board & education': 'cap',
  'Education & training': 'cap',
  'References': 'people',
  'Training & CME': 'cap',
  'Claims & board actions': 'landmark',
  'Disclosure questions': 'pen',
  'Facility enrollment checklist': 'file',
  'Malpractice': 'shield',
  'Medicare, Medicaid & disclosures': 'landmark',
  'Directory': 'book',
  'Locations': 'pin',
  'Licenses by state': 'license',
  'Provider documents': 'file',
  'Group documents': 'file',
  'Malpractice policies in CAQH': 'shield',
  'Work history': 'briefcase',
  'Taxonomies (NPPES)': 'tag',
  'Hospital / facility privileges': 'hospital',
  'Practice locations in CAQH': 'pin',
  'Exclusion checks': 'search',
  'Verification log': 'shield',
  'Facility/Group': 'building',
  'Authorized signer & credentialing contact': 'pen',
  'Facility/Group license': 'license',
  'Group liability insurance': 'shield',
  'Service location': 'pin',
  'Billing, correspondence & pay-to': 'card',
  'Office manager': 'person',
  'Access & services': 'door',
  'Location schedule': 'clock',
  'Ownership & control interests': 'people',
  'Monthly checks': 'calendar',
} satisfies Record<string, Art>;

/** Short names for the jump buttons, where the full label is long. */
const SHORT: Partial<Record<keyof typeof TITLES, string>> = {
  'IDs & CAQH': 'IDs', 'Main license & DEA': 'License & DEA', 'Board & education': 'Board',
  'Medicare, Medicaid & disclosures': 'Medicare & Medicaid', 'Licenses by state': 'State licenses',
  'Provider documents': 'Documents', 'Group documents': 'Documents', 'Verification log': 'Verification', 'Malpractice policies in CAQH': 'CAQH policies',
  'Education & training': 'Education', 'Training & CME': 'CME', 'Claims & board actions': 'Claims', 'Disclosure questions': 'Disclosures', 'Facility enrollment checklist': 'Enrollment checklist',
  'Taxonomies (NPPES)': 'Taxonomies', 'Hospital / facility privileges': 'Hospitals', 'Practice locations in CAQH': 'CAQH locations',
  'Authorized signer & credentialing contact': 'Signer & contact', 'Facility/Group license': 'License', 'Group liability insurance': 'Liability',
  'Billing, correspondence & pay-to': 'Billing', 'Access & services': 'Access', 'Location schedule': 'Schedule', 'Ownership & control interests': 'Ownership',
};
export type TopicTitle = keyof typeof TITLES;

const Symbol = ({ art }: { art: Art }) => <span className="symbol" aria-hidden="true"><Icon>{ART[art]}</Icon></span>;

/** A card heading with its subject's icon. */
export function CardTitle({ title, children }: { title: string; children?: ReactNode }) {
  const topic = TITLES[title as TopicTitle] as Art | undefined;
  return <h3 className="card-title" data-jump={SHORT[title as TopicTitle] ?? title}>{topic && <Symbol art={topic} />}<span>{title}{children}</span></h3>;
}

/** Initials disc, so a provider is quick to spot. Decorative: the name is always beside it. */
export const Avatar = ({ first, last }: { first: string; last: string }) => (
  <span className="avatar" aria-hidden="true">{`${first.trim().charAt(0)}${last.trim().charAt(0)}`.toUpperCase() || <Icon>{ART.person}</Icon>}</span>
);

/** Fills an empty screen with what to do first. */
export const EmptyState = ({ icon, title, actions, children }: { icon: Art; title: string; /** Buttons that do it. */ actions?: ReactNode; children: ReactNode }) => (
  <div className="empty-state"><Symbol art={icon} /><h3>{title}</h3><p>{children}</p>{actions && <div className="empty-actions">{actions}</div>}</div>
);
