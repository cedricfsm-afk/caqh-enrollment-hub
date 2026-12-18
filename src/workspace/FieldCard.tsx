import { useEffect, useRef, useState } from 'react';
import type { FieldDef } from './fields';
import { CopyButton } from '../ui/CopyButton';

interface Props<T> {
  def: FieldDef<T>;
  value: unknown;
  flagged: boolean;
  onSave: (value: unknown) => void;
  onConfirm: () => void;
}

const toText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/** One quick-copy field: edit in place, Copy, and a Needs Review state. */
export function FieldCard<T>({ def, value, flagged, onSave, onConfirm }: Props<T>) {
  const [draft, setDraft] = useState(toText(value));
  useEffect(() => setDraft(toText(value)), [value]);
  const commit = () => {
    if (draft === toText(value)) return;
    onSave(def.kind === 'list' ? draft.split(',').map((s) => s.trim()).filter(Boolean) : draft.trim());
  };
  const id = `f-${def.field}`;
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={flagged ? 'field needs-review' : 'field'} data-testid={`field-${def.field}`}>
      <label htmlFor={id}>{def.label}</label>
      <div className="field-row">
        {def.kind === 'yesno' ? (
          <select id={id} value={draft} onChange={(e) => { setDraft(e.target.value); onSave(e.target.value); }}>
            <option value="">—</option><option>Yes</option><option>No</option>
          </select>
        ) : (
          <input ref={inputRef} id={id} type={def.kind === 'date' ? 'date' : 'text'} value={draft}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        )}
        <CopyButton label={def.label} value={toText(value)} selectTarget={def.kind === 'yesno' ? undefined : () => inputRef.current} />
      </div>
      {flagged && (
        <span className="review">
          <span className="badge warn">Needs Review</span>
          <button type="button" onClick={onConfirm}>Confirm</button>
        </span>
      )}
    </div>
  );
}
