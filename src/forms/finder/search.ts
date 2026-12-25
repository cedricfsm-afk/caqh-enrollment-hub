import { SEED_PAYERS } from '../../core/db/payers';
import { SEED_PAYER_ALIASES } from '../../core/db/payer-aliases';
import { SPECIALTIES, type PayerForm, type Specialty } from './types';

export interface FormQuery {
  text: string;
  /** '' = any state. */
  state: string;
  who: '' | 'individual' | 'group';
  specialty: '' | Specialty;
  file: '' | PayerForm['file'];
}

/** Lower case, "&" as "and", punctuation dropped, so "Scott & White" and "scott and white" match. */
const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

const haystack = (f: PayerForm): string => {
  const seed = f.payer_id ? SEED_PAYERS.find((p) => p.payer_id === f.payer_id)?.name ?? '' : '';
  return norm([f.payer, seed, ...(f.payer_id ? SEED_PAYER_ALIASES[f.payer_id] ?? [] : []), f.title, f.note ?? '',
    ...f.specialty.map((k) => SPECIALTIES[k])].join(' '));
};

/**
 * Every word typed must appear. Forms used in every state match any state picked, and forms for every specialty
 * match any specialty picked (after the ones made for it). "Group" covers facilities.
 */
export function searchForms(forms: PayerForm[], q: FormQuery): PayerForm[] {
  const words = norm(q.text).split(' ').filter(Boolean);
  return forms
    .filter((f) => {
      const hay = haystack(f);
      return words.every((w) => hay.includes(w))
        && (!q.state || !f.states.length || f.states.includes(q.state))
        && (!q.who || (q.who === 'individual' ? f.who.includes('individual') : f.who.some((w) => w !== 'individual')))
        && (!q.specialty || !f.specialty.length || f.specialty.includes(q.specialty))
        && (!q.file || f.file === q.file);
    })
    .sort((a, b) => (q.specialty ? Number(!a.specialty.length) - Number(!b.specialty.length) : 0)
      || a.payer.localeCompare(b.payer) || a.title.localeCompare(b.title));
}
