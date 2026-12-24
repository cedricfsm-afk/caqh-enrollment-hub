import { useEffect, useRef, useState } from 'react';
import { copyKeys } from '../app/device';
import { CheckIcon, CopyIcon } from './icons';

type State = 'idle' | 'copied' | 'manual';

interface Props {
  value: string;
  label: string;
  /** Visible element to select when the clipboard is unavailable. Defaults to the button's own (visible) value text. */
  selectTarget?: () => HTMLInputElement | HTMLElement | null;
  /** Gets the text only when Copy is pressed, for values that stay hidden. `value` then only says that there is one. */
  load?: () => Promise<string>;
  /** Called instead of selecting text when a hidden value could not be copied. */
  onBlocked?: () => void;
}

export function CopyButton({ value, label, selectTarget, load, onBlocked }: Props) {
  const [state, setState] = useState<State>('idle');
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (state !== 'copied') return;
    const t = setTimeout(() => setState('idle'), 1500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(load ? await load() : value);
      setState('copied');
    } catch {
      if (load) return onBlocked?.();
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
      {!selectTarget && !load && <span ref={ref} className="copy-value" title={value || undefined} data-testid={`copy-${label}`}>{value}</span>}
      <button type="button" className={`copy-btn ${state}`} aria-label={`Copy ${label}`} title={value ? `Copy ${label}` : undefined}
        onClick={() => void copy()} disabled={!value}>
        {state === 'copied' ? <><CheckIcon /><span>Copied!</span></> : state === 'manual' ? <span>Press {copyKeys()}</span> : <CopyIcon />}
      </button>
    </span>
  );
}
