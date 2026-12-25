import { useEffect, useRef, useState } from 'react';
import type { FieldDef } from '../../core/model/fields';
import { CopyButton } from '../../ui/CopyButton';
import { DateInput } from '../../ui/DateInput';
import { DefaultTag } from '../../ui/DefaultTag';
import { fmtDate } from '../../core/model/dates';

interface Props<T> {
  def: FieldDef<T>;
  value: unknown;
  flagged: boolean;
  onSave: (value: unknown) => void;
  onConfirm: () => void;
  /** Set when the value is an unconfirmed app default: the text forms use for it. */
  defaultValue?: string;
}

const toText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/** One quick-copy field: edit in place, Copy, and a Needs Review state. */
export function FieldCard<T>({ def, value, flagged, onSave, onConfirm, defaultValue }: Props<T>) {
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
        ) : def.kind === 'date' ? (
          <DateInput ref={inputRef} id={id} value={toText(value)} onChange={(v) => onSave(v)} />
        ) : (
          <input ref={inputRef} id={id} type="text" value={draft}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        )}
        <CopyButton label={def.label} value={def.kind === 'date' ? fmtDate(toText(value)) : toText(value)} selectTarget={def.kind === 'yesno' ? undefined : () => inputRef.current} />
      </div>
      {!flagged && defaultValue !== undefined && <DefaultTag label={def.label} value={defaultValue} blank={!toText(value)} onConfirm={onConfirm} />}
      {flagged && (
        <span className="review">
          <span className="badge warn">Needs Review</span>
          <button type="button" onClick={onConfirm}>Confirm</button>
        </span>
      )}
    </div>
  );
}
