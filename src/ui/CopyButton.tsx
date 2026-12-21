import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon } from './icons';

type State = 'idle' | 'copied' | 'manual';

interface Props {
  value: string;
  label: string;
  /** Visible element to select when the clipboard is unavailable. Defaults to the button's own (visible) value text. */
  selectTarget?: () => HTMLInputElement | HTMLElement | null;
}

export function CopyButton({ value, label, selectTarget }: Props) {
  const [state, setState] = useState<State>('idle');
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (state !== 'copied') return;
    const t = setTimeout(() => setState('idle'), 1500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      const target = selectTarget?.();
      if (target instanceof HTMLInputElement) {
        target.focus();
        target.select();
        setState('manual');
        return;
      }
      const el = target ?? ref.current;
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      setState('manual');
    }
  }

  return (
    <span className="copy">
      {!selectTarget && <span ref={ref} className="copy-value" title={value || undefined} data-testid={`copy-${label}`}>{value}</span>}
      <button type="button" className={`copy-btn ${state}`} aria-label={`Copy ${label}`} title={value ? `Copy ${label}` : undefined}
        onClick={() => void copy()} disabled={!value}>
        {state === 'copied' ? <><CheckIcon /><span>Copied!</span></> : state === 'manual' ? <span>Press ⌘C</span> : <CopyIcon />}
      </button>
    </span>
  );
}
