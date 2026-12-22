export type FormFor = 'individual' | 'group' | 'facility';

export const SPECIALTIES = {
  aba: 'ABA / Autism',
  bh: 'Behavioral Health',
  dental: 'Dental',
  dme: 'DME and Supplies',
  hearing: 'Hearing',
  homecare: 'Home Health, Hospice and Long-Term Care',
  hospital: 'Hospital / Institution',
  lab: 'Lab, Imaging and Sleep',
  maternity: 'Maternity, Doula and Lactation',
  nursing: 'Nurse Practitioner, PA and Nursing',
  nutrition: 'Nutrition and Diabetes Prevention',
  pharmacy: 'Pharmacy',
  surgery: 'Surgery Center and Anesthesia',
  therapy: 'PT, OT and Speech',
  transport: 'Ambulance and Transportation',
  vision: 'Vision',
} as const;
export type Specialty = keyof typeof SPECIALTIES;

/** One official form a payer (or state) publishes for joining its network. Links only: the app never fetches them. */
export interface PayerForm {
  /** Payer or agency name, as people search for it. */
  payer: string;
  /** Pre-loaded payer this belongs to, so its other names match in search too. */
  payer_id?: string;
  /** Two-letter states; empty = used in every state. */
  states: string[];
  title: string;
  who: FormFor[];
  /** Empty = not tied to one specialty, so it fits all of them. */
  specialty: Specialty[];
  /** 'print' = a PDF with no fillable boxes; 'online' = no file, only the payer's own web page. */
  file: 'pdf' | 'xlsx' | 'print' | 'online';
  /** The PDF has fillable boxes but is password-protected, so this app can't fill it. */
  locked?: boolean;
  url: string;
  note?: string;
}
