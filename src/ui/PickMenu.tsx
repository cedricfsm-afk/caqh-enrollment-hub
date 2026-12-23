import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from './icons';

/**
 * A drop-down of tick boxes. The closed button says what is picked, so a long list takes one line.
 * Stays open while ticking; closes on Esc or a click outside.
 */
export function PickMenu({ label, summary, search, tools, children, className = '' }: {
  label: string;
  /** What is picked now, e.g. "Aetna, Medicare +4". */
  summary: string;
  /** Placeholder of the search box. Leave out for short lists. */
  search?: string;
  /** Quick picks above the list. */
  tools?: ReactNode;
  /** Gets the lower-case search text. */
  children: (needle: string) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.contains(document.activeElement)) { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className={`pick-menu ${className}`.trim()} ref={ref}>
      <button ref={btn} type="button" className="pick-btn" aria-expanded={open} aria-controls={id} aria-label={`${label}: ${summary}`} title={summary}
        onClick={() => { setOpen((o) => !o); setQ(''); }}>
        <span className="pick-label">{label}</span><span className="pick-sum">{summary}</span><ChevronDown />
      </button>
      {open && (
        <div id={id} className="pick-panel" role="group" aria-label={label}>
          {(search || tools) && (
            <div className="pick-top">
              {search && <input type="search" aria-label={search} placeholder={search} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />}
              {tools && <div className="pick-tools">{tools}</div>}
            </div>
          )}
          <div className="pick-list">{children(q.trim().toLowerCase())}</div>
        </div>
      )}
    </div>
  );
}

/** "Aetna, Medicare +4", or the words for all / none. */
export const pickSummary = (names: string[], total: number, words = { all: 'All', none: 'None' }): string =>
  !names.length ? words.none : names.length === total ? `${words.all} (${total})` : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
