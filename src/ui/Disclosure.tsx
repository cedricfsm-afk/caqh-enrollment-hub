import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from './icons';

/**
 * A button that drops down a short list of actions (disclosure pattern: items stay
 * plain buttons). Closes on Esc, on a click outside, and after any item is used.
 */
export function Disclosure({ label, icon, align = 'end', className = '', children }: {
  label: string;
  icon?: ReactNode;
  align?: 'start' | 'end';
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className={`disclosure ${className}`} ref={ref}>
      <button ref={btn} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {icon}<span>{label}</span><ChevronDown />
      </button>
      {open && (
        <div id={id} className={`disclosure-panel ${align}`} role="group" aria-label={label}
          // The item is gone once used. Focus goes to the menu button first, so a dialog hands it back there.
          onClickCapture={(e) => { if ((e.target as HTMLElement).closest('button')) btn.current?.focus(); }}
          onClick={(e) => { if ((e.target as HTMLElement).closest('button')) setOpen(false); }}>
          {children}
        </div>
      )}
    </div>
  );
}
