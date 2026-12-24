import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FIRST_FIELD = 'input:not([disabled]):not([hidden]):not([type=hidden]):not([type=checkbox]):not([type=radio]), select:not([disabled]), textarea:not([disabled])';

/**
 * One dialog shell for the whole app: moves focus in, keeps Tab inside, closes on Esc,
 * hands focus back on close, and lays a scrim over the page (but not the pinned top bar,
 * so the tabs stay clickable).
 */
export function Modal({ label, onClose, className = '', onSubmit, children }: {
  label: string;
  onClose: () => void;
  className?: string;
  /** Wraps the content in a form (display: contents) so Enter submits. */
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read before the dialog is on the page: a box in it with autoFocus takes the focus before any effect runs.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) {
      const target = el.querySelector<HTMLElement>(FIRST_FIELD) ?? el;
      target.focus();
    }
    return () => { if (opener && opener.isConnected) opener.focus(); };
  }, [opener]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.closest('[hidden], [inert]') && getComputedStyle(n).visibility !== 'hidden');
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === ref.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  return (
    <>
      <div className="modal-scrim" aria-hidden="true" />
      <div ref={ref} className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}>
        {onSubmit ? <form className="modal-form" onSubmit={onSubmit}>{children}</form> : children}
      </div>
    </>
  );
}
