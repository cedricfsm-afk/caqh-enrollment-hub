import { useCallback, useEffect, useId } from 'react';

/** Open editors that hold edits the user has not saved yet. */
const dirty = new Set<string>();

const mark = (id: string, on: boolean) => { if (on) dirty.add(id); else dirty.delete(id); };

/**
 * Marks the calling editor as holding unsaved edits while `isDirty` is true. The function it gives back marks it
 * at once, for an edit found out while the user is already leaving.
 */
export function useUnsaved(isDirty: boolean): (on: boolean) => void {
  const id = useId();
  useEffect(() => {
    if (!isDirty) return;
    mark(id, true);
    return () => mark(id, false);
  }, [id, isDirty]);
  return useCallback((on: boolean) => mark(id, on), [id]);
}

export const hasUnsaved = (): boolean => dirty.size > 0;

/** True when nothing is unsaved, or the user agrees to lose it. Call before closing a dialog. */
export const confirmDiscard = (): boolean => dirty.size === 0 || window.confirm('Close without saving? Your changes will be lost.');
