import type { CaqhProfile, YesNo } from './types';

/** Question 16 is explained on a claims form, not in the explanation lines. */
export const CLAIMS_QUESTION = '16';

/**
 * The 23 disclosure questions, as the Texas Standardized Credentialing Application words and numbers them.
 * CAQH answers are stored under the same numbers. Only question 20 is shortened.
 */
export const DISCLOSURE_GROUPS: Array<{ title: string; questions: Array<[no: string, text: string]> }> = [
  { title: 'Licensure', questions: [
    ['1', 'Has your license to practice, in your profession, ever been denied, suspended, revoked, restricted, voluntarily surrendered while under investigation, or have you ever been subject to a consent order, probation or any conditions or limitations by any state licensing board?'],
    ['2', 'Have you ever received a reprimand or been fined by any state licensing board?'],
  ] },
  { title: 'Hospital privileges and other affiliations', questions: [
    ['3', 'Have your clinical privileges or Medical Staff membership at any hospital or healthcare institution ever been denied, suspended, revoked, restricted, denied renewal or subject to probationary or to other disciplinary conditions (for reasons other than non-completion of medical records when quality of care was not adversely affected) or have proceedings toward any of those ends been instituted or recommended by any hospital or healthcare institution, medical staff or committee, or governing board?'],
    ['4', 'Have you voluntarily surrendered, limited your privileges or not reapplied for privileges while under investigation?'],
    ['5', 'Have you ever been terminated for cause or not renewed for cause from participation, or been subject to any disciplinary action, by any managed care organizations (including HMOs, PPOs, or provider organizations such as IPAs, PHOs)?'],
  ] },
  { title: 'Education, training and board certification', questions: [
    ['6', 'Were you ever placed on probation, disciplined, formally reprimanded, suspended or asked to resign during an internship, residency, fellowship, preceptorship or other clinical education program? If you are currently in a training program, have you been placed on probation, disciplined, formally reprimanded, suspended or asked to resign?'],
    ['7', 'Have you ever, while under investigation, voluntarily withdrawn or prematurely terminated your status as a student or employee in any internship, residency, fellowship, preceptorship, or other clinical education program?'],
    ['8', 'Have any of your board certifications or eligibility ever been revoked?'],
    ['9', 'Have you ever chosen not to re-certify or voluntarily surrendered your board certification(s) while under investigation?'],
  ] },
  { title: 'DEA or state drug registration', questions: [
    ['10', 'Have your Federal DEA and/or DPS Controlled Substances Certificate(s) or authorization(s) ever been denied, suspended, revoked, restricted, denied renewal, or voluntarily relinquished?'],
  ] },
  { title: 'Medicare, Medicaid or other government programs', questions: [
    ['11', 'Have you ever been disciplined, excluded from, debarred, suspended, reprimanded, sanctioned, censured, disqualified or otherwise restricted in regard to participation in the Medicare or Medicaid program, or in regard to other federal or state governmental health care plans or programs?'],
  ] },
  { title: 'Other sanctions or investigations', questions: [
    ['12', 'Are you currently or have you ever been the subject of an investigation by any hospital, licensing authority, DEA or DPS authorizing entities, education or training program, Medicare or Medicaid program, or any other private, federal or state health program?'],
    ['13', 'To your knowledge, has information pertaining to you ever been reported to the National Practitioner Data Bank or Healthcare Integrity and Protection Data Bank?'],
    ['14', 'Have you ever received sanctions from or been the subject of investigation by any regulatory agencies (e.g., CLIA, OSHA, etc.)?'],
    ['15', 'Have you ever been investigated, sanctioned, reprimanded or cautioned by a military hospital, facility, or agency, or voluntarily terminated or resigned while under investigation by a hospital or healthcare facility of any military agency?'],
  ] },
  { title: 'Malpractice claims', questions: [
    ['16', 'Have you had any malpractice actions within the past 5 years (pending, settled, arbitrated, mediated or litigated)?'],
  ] },
  { title: 'Criminal', questions: [
    ['17', 'Have you ever been convicted of, pled guilty to, or pled nolo contendere to any felony that is reasonably related to your qualifications, competence, functions, or duties as a medical professional?'],
    ['18', 'Have you ever been convicted of, pled guilty to, or pled nolo contendere to any felony including an act of violence, child abuse or a sexual offense?'],
    ['19', 'Have you been court-martialed for actions related to your duties as a medical professional?'],
  ] },
  { title: 'Ability to perform the job', questions: [
    ['20', 'Are you currently engaged in the illegal use of drugs? ("Currently" means recently enough that it may still affect the ability to practice. Drugs taken under the supervision of a licensed health care professional do not count. The form has the full definition.)'],
    ['21', 'Do you use any chemical substances that would in any way impair or limit your ability to practice medicine and perform the functions of your job with reasonable skill and safety?'],
    ['22', 'Do you have any reason to believe that you would pose a risk to the safety or well-being of your patients?'],
    ['23', 'Are you unable to perform the essential functions of a practitioner in your area of practice, with or without reasonable accommodation?'],
  ] },
];
export const QUESTION_NOS = DISCLOSURE_GROUPS.flatMap((g) => g.questions.map(([no]) => no));

type Answers = Partial<Pick<CaqhProfile, 'disclosures' | 'disclosure_notes'>>;

/** The clean-record answer. Every question asks about a problem, so it is No for all 23. */
export const CLEAN_ANSWER: YesNo = 'No';
/** What forms print: the answer on file, or the clean-record default. A default is never stored, so it always shows as one. */
export const answerFor = (p: Answers, no: string): YesNo => p.disclosures?.[no] || CLEAN_ANSWER;
/** Questions still on the default: nobody answered or confirmed them. */
export const defaultAnswers = (p: Answers): string[] => QUESTION_NOS.filter((no) => !p.disclosures?.[no]);
const yesNos = (p: Answers) => QUESTION_NOS.filter((no) => p.disclosures?.[no] === 'Yes');

export const answeredCount = (p: Answers): number => QUESTION_NOS.filter((no) => p.disclosures?.[no]).length;
/** Yes answers that a form asks to explain and that have no explanation yet. */
export const unexplained = (p: Answers): string[] => yesNos(p).filter((no) => no !== CLAIMS_QUESTION && !p.disclosure_notes?.[no]?.trim());
export const explained = (p: Answers): Array<{ no: string; note: string }> =>
  yesNos(p).filter((no) => no !== CLAIMS_QUESTION && p.disclosure_notes?.[no]?.trim()).map((no) => ({ no, note: p.disclosure_notes![no].replace(/\s+/g, ' ').trim() }));

/** What the one-line "adverse action" field becomes, from confirmed answers only: Yes with any Yes, No once all are No, else not known. */
export function adverseAction(p: Answers): YesNo {
  return yesNos(p).length ? 'Yes' : answeredCount(p) === QUESTION_NOS.length ? 'No' : '';
}

/** The explanation page of the Texas form: 26 lines, each with a box for the question number. */
export const EXPLAIN_LINES = 26;
const LINE_CHARS = 85;
/** Explanations broken into form lines. The number goes on the first line of each. */
export function explainLines(p: Answers): Array<{ no: string; text: string }> {
  const out: Array<{ no: string; text: string }> = [];
  for (const { no, note } of explained(p)) {
    let line = '', first = true;
    const push = () => { out.push({ no: first ? no : '', text: line }); first = false; line = ''; };
    for (const w of note.split(' ').flatMap((x) => x.match(new RegExp(`.{1,${LINE_CHARS}}`, 'g')) ?? [])) {
      if (line && line.length + 1 + w.length > LINE_CHARS) push();
      line = line ? `${line} ${w}` : w;
    }
    push();
  }
  // Never cut an explanation without saying so.
  return out.length <= EXPLAIN_LINES ? out : [...out.slice(0, EXPLAIN_LINES - 1), { no: '', text: '(Continued on an attached page.)' }];
}
