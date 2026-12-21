import { useEffect, useId } from 'react';

/** Open editors that hold edits the user has not saved yet. */
const dirty = new Set<string>();

/** Marks the calling editor as holding unsaved edits while `isDirty` is true. */
export function useUnsaved(isDirty: boolean): void {
  const id = useId();
  useEffect(() => {
    if (!isDirty) return;
    dirty.add(id);
    return () => { dirty.delete(id); };
  }, [id, isDirty]);
}

/** True when nothing is unsaved, or the user agrees to lose it. Call before closing a dialog. */
export const confirmDiscard = (): boolean => dirty.size === 0 || window.confirm('Close without saving? Your changes will be lost.');
