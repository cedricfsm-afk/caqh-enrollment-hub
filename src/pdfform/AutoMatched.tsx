/** Says that the app matched boxes by itself, for as long as nobody has checked them. */
export function AutoMatchedNote({ count, what, onChecked }: { count: number; what: string; onChecked: () => void }) {
  if (!count) return null;
  return (
    <div role="note" aria-label="Auto-suggested matches" className="auto-note">
      <span><b>{count} {what}{count === 1 ? ' was' : 's were'} matched automatically.</b> They are suggestions, marked &quot;Auto&quot; below. Check them before you send the form.</span>
      <button type="button" onClick={onChecked}>Mark all as checked</button>
    </div>
  );
}
export const AutoTag = () => <span className="badge auto-tag" title="Matched automatically. Not checked yet.">Auto</span>;
