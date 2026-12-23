import type { ChecklistItem, ProviderType } from './types';

/*
 * Starting lists by provider type. "required" holds only what defines the profession and what payers ask of
 * nearly everyone. Anything that turns on the state, the payer or the job is "if_applies", so it never raises
 * a false gap. Users edit these lists; edits are saved and backed up.
 */
const req = (...docs: string[]): ChecklistItem[] => docs.map((doc) => ({ doc, need: 'required' }));
const maybe = (...docs: string[]): ChecklistItem[] => docs.map((doc) => ({ doc, need: 'if_applies' }));
const COMMON = req('Photo ID', 'State License', 'Malpractice COI', 'CV');
const PRESCRIBER = maybe('DEA Certificate', 'State CSR');
const LAST = maybe('Gap Explanation', 'Signed Attestation');
const COLLAB = 'Collaborative / Supervision Agreement';

const t = (id: string, label: string, ...items: ChecklistItem[][]): ProviderType => ({ id, label, items: [...COMMON, ...items.flat(), ...LAST] });

export const PROVIDER_TYPES: ProviderType[] = [
  t('physician', 'Physician (MD, DO)', PRESCRIBER, maybe('Board Cert', 'Residency / Fellowship Certificate', 'ECFMG / Diploma', 'Hospital Privileges Letter')),
  t('np', 'Nurse practitioner (NP, APRN)', req('National Certification (ANCC, AANPCB or other)'), PRESCRIBER, maybe(COLLAB, 'RN License')),
  t('pa', 'Physician assistant / associate (PA)', req('NCCPA Certificate'), PRESCRIBER, maybe(COLLAB)),
  t('crna', 'Nurse anesthetist (CRNA)', req('NBCRNA Certificate'), PRESCRIBER, maybe(COLLAB, 'RN License')),
  t('cnm', 'Certified nurse midwife (CNM)', req('AMCB Certificate'), PRESCRIBER, maybe(COLLAB, 'RN License', 'Hospital Privileges Letter')),
  t('cns', 'Clinical nurse specialist (CNS)', req('National Certification (ANCC, AACN or other)'), PRESCRIBER, maybe(COLLAB, 'RN License')),
  t('psychologist', 'Psychologist (PhD, PsyD)', maybe('Doctoral Diploma', 'Board Cert')),
  t('lcsw', 'Clinical social worker (LCSW, LICSW)', maybe("Master's Diploma")),
  t('counselor', 'Counselor (LPC, LMHC, LPCC)', maybe("Master's Diploma", 'NBCC Certificate', 'Supervision Agreement')),
  t('lmft', 'Marriage and family therapist (LMFT)', maybe("Master's Diploma", 'Supervision Agreement')),
  t('sud', 'Substance use counselor (LCDC, LADC, CADC)', maybe('Certification Board Certificate', 'Supervision Agreement')),
  // Not every state licenses behavior analysts, so the license is "if it applies" here.
  { id: 'bcba', label: 'Behavior analyst (BCBA, BCBA-D)', items: [...req('Photo ID', 'BACB Certificate', 'Malpractice COI', 'CV'), ...maybe('State License', "Master's Diploma"), ...LAST] },
  { id: 'rbt', label: 'Behavior technician (RBT)', items: [...req('Photo ID', 'BACB Certificate'), ...maybe('State License', 'Supervision Agreement', 'Malpractice COI', 'Background Check', 'CPR / BLS Card')] },
  t('pt', 'Physical therapist (PT)', maybe('Board Cert')),
  t('ot', 'Occupational therapist (OT)', maybe('NBCOT Certificate')),
  t('slp', 'Speech-language pathologist (SLP)', maybe('ASHA CCC Certificate')),
  t('audiologist', 'Audiologist (AuD)', maybe('ASHA CCC Certificate', 'Hearing Aid Dispenser License')),
  t('dentist', 'Dentist (DDS, DMD)', PRESCRIBER, maybe('Dental Diploma', 'Specialty Certificate', 'Sedation / Anesthesia Permit', 'CPR / BLS Card', 'X-Ray Certification')),
  t('optometrist', 'Optometrist (OD)', PRESCRIBER, maybe('Therapeutic / Glaucoma Certification', 'Board Cert')),
  t('podiatrist', 'Podiatrist (DPM)', PRESCRIBER, maybe('Board Cert', 'Hospital Privileges Letter')),
  t('chiropractor', 'Chiropractor (DC)', maybe('Chiropractic Diploma', 'X-Ray Certification')),
  t('dietitian', 'Dietitian (RD, RDN)', req('CDR Registration Card'), []),
  t('pharmacist', 'Pharmacist (PharmD, RPh)', maybe('Collaborative Practice Agreement', 'Immunization Certificate')),
  t('acupuncturist', 'Acupuncturist (LAc)', maybe('NCCAOM Certificate')),
  { id: 'other', label: 'Other provider', items: [...COMMON, ...maybe('Board Cert'), ...LAST] },
];

// Whole-word matches on the degree and CAQH provider type, most specific first.
const HINTS: Array<[RegExp, string]> = [
  [/\bCRNA\b|nurse anesthe/i, 'crna'], [/\bCNM\b|midwife/i, 'cnm'], [/\bCNS\b|clinical nurse spec/i, 'cns'],
  [/\b(NP|FNP|APRN|APN|ARNP|PMHNP|AGNP|CNP|DNP|CRNP)\b|nurse practitioner|advanced practice/i, 'np'],
  [/\bPA(-?C)?\b|physician (assistant|associate)/i, 'pa'], [/\bDPM\b|podiat/i, 'podiatrist'], [/\bBCBA(-?D)?\b|behavior analyst/i, 'bcba'],
  [/\bRBT\b|behavior tech/i, 'rbt'], [/\b(LCSW|LICSW|LISW|LCSW-?[RCS])\b|social worker/i, 'lcsw'], [/\bLMFT\b|marriage/i, 'lmft'],
  [/\b(LPC|LMHC|LPCC|LCPC|LCMHC|LPC-?A)\b|professional counselor|mental health counselor/i, 'counselor'],
  [/\b(LCDC|LADC|CADC|LCADC|LAC)\b|substance|alcohol|addiction couns/i, 'sud'], [/\bPsyD\b|psycholog/i, 'psychologist'],
  [/\b(DDS|DMD)\b|dentist/i, 'dentist'], [/\bOD\b|optometr/i, 'optometrist'], [/\b(DPT|PT)\b|physical therap/i, 'pt'],
  [/\b(OTR|OT|OTD)\b|occupational therap/i, 'ot'], [/\b(SLP|CCC-SLP)\b|speech/i, 'slp'], [/\bAuD\b|audiolog/i, 'audiologist'],
  [/\bDC\b|chiropract/i, 'chiropractor'], [/\b(RD|RDN|LDN)\b|dietit/i, 'dietitian'], [/\b(PharmD|RPh)\b|pharmacist/i, 'pharmacist'],
  [/\b(LAc|DAOM)\b|acupunct/i, 'acupuncturist'], [/\b(MD|DO|MBBS)\b|medical doctor|osteopath|^physician$/i, 'physician'],
];
/** Best guess from the degree and CAQH data. Only ever offered to the user, never applied. */
export function guessType(degree: string, caqhType = '', specialty = ''): string | null {
  const d = degree.replace(/\./g, '');
  for (const s of [d, caqhType, specialty]) for (const [re, id] of HINTS) if (s.trim() && re.test(s.trim())) return id;
  return null;
}
