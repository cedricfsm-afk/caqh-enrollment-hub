/** Marks a value the app filled in by default, until someone confirms or edits it. */
export function DefaultTag({ label, value, blank, onConfirm }: { label: string; value: string; blank?: boolean; onConfirm: () => void }) {
  return (
    <span className="review default-tag">
      <span className="badge">Default{blank ? `: forms use "${value}"` : ''}</span>
      <button type="button" className="quiet" aria-label={`Confirm ${label}`} onClick={onConfirm}>Confirm</button>
    </span>
  );
}
