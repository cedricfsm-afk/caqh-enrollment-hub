import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { DATE_FORMAT, fmtDate, parseDate } from '../core/model/dates';
import { useUnsaved } from './unsaved';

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

const PROBLEM = `Not saved. Use ${DATE_FORMAT}.`;

/**
 * Date box that shows and takes MM-DD-YYYY (ISO typed in works too); saves on blur / Enter.
 * Text that is not a date is never dropped quietly: the box says so, its form can't be sent, and leaving asks first.
 */
export const DateInput = forwardRef<HTMLInputElement, Props>(function DateInput({ value, onChange, ...rest }, ref) {
  const [text, setText] = useState(fmtDate(value ?? ''));
  const [bad, setBad] = useState(false);
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);
  const markUnsaved = useUnsaved(bad);
  // Stops the form around it from saving the old date.
  useLayoutEffect(() => { input.current?.setCustomValidity(bad ? PROBLEM : ''); }, [bad]);
  // Follow a changed stored value during render, not in an effect: an effect's first run can land late and wipe typed text.
  const [shown, setShown] = useState(value);
  if (value !== shown) { setShown(value); setText(fmtDate(value ?? '')); setBad(false); }
  const flag = (on: boolean) => { markUnsaved(on); setBad(on); };
  const commit = () => {
    const iso = parseDate(text);
    if (iso === null) return flag(true);
    flag(false);
    setText(fmtDate(iso));
    if (iso !== (value ?? '')) onChange(iso);
  };
  return (
    <span className={bad ? 'date-box bad' : 'date-box'}>
      <input ref={input} type="text" inputMode="numeric" placeholder={DATE_FORMAT} autoComplete="off" {...rest}
        className={[rest.className, bad ? 'bad-date' : ''].filter(Boolean).join(' ') || undefined}
        aria-invalid={bad || undefined} aria-describedby={bad ? errorId : undefined}
        value={text} onChange={(e) => { setText(e.target.value); if (bad && parseDate(e.target.value) !== null) flag(false); }} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
      {bad && <span id={errorId} role="alert" className="date-error">Not saved. Use <span className="nowrap">{DATE_FORMAT}</span>.</span>}
    </span>
  );
});
