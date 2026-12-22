import { forwardRef, useState } from 'react';
import { DATE_FORMAT, fmtDate, parseDate } from '../model/dates';

interface Props {
  /** Stored ISO date (YYYY-MM-DD) or ''. */
  value: string;
  /** Called with ISO YYYY-MM-DD, or '' when cleared. Not called for text that is not a date. */
  onChange: (iso: string) => void;
  id?: string;
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
}

/** Date box that shows and takes MM-DD-YYYY (ISO typed in works too); saves on blur / Enter. */
export const DateInput = forwardRef<HTMLInputElement, Props>(function DateInput({ value, onChange, ...rest }, ref) {
  const [text, setText] = useState(fmtDate(value ?? ''));
  const [bad, setBad] = useState(false);
  // Follow a changed stored value during render, not in an effect: an effect's first run can land late and wipe typed text.
  const [shown, setShown] = useState(value);
  if (value !== shown) { setShown(value); setText(fmtDate(value ?? '')); setBad(false); }
  const commit = () => {
    const iso = parseDate(text);
    if (iso === null) return setBad(true);
    setBad(false);
    setText(fmtDate(iso));
    if (iso !== (value ?? '')) onChange(iso);
  };
  return (
    <input ref={ref} type="text" inputMode="numeric" placeholder={DATE_FORMAT} autoComplete="off" {...rest}
      className={[rest.className, bad ? 'bad-date' : ''].filter(Boolean).join(' ') || undefined}
      aria-invalid={bad || undefined} title={bad ? `Use ${DATE_FORMAT}` : undefined}
      value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
  );
});
