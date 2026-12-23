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
