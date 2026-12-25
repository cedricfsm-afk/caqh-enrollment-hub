export type Need = 'required' | 'if_applies';
export interface ChecklistItem {
  /** Document name, as ticked on the provider's document list. */
  doc: string;
  need: Need;
  /** Only in these states. Missing or empty = every state. */
  states?: string[];
}
export interface ProviderType {
  id: string;
  label: string;
  items: ChecklistItem[];
}
/** A kind of facility that enrolls as an organization, not as a person. */
export interface FacilityType extends ProviderType {
  /** The Medicare application for this kind of facility. */
  medicare: string;
  /** Needs a CLIA number to work at all. */
  clia?: boolean;
}
