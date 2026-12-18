import { useEffect, useRef, useState } from 'react';

type State = 'idle' | 'copied' | 'manual';

export function CopyButton({ value, label }: { value: string; label: string }) {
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
      const el = ref.current;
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
      <span ref={ref} className="copy-value" data-testid={`copy-${label}`}>{value}</span>
      <button type="button" aria-label={`Copy ${label}`} onClick={() => void copy()} disabled={!value}>
        {state === 'copied' ? 'Copied!' : state === 'manual' ? 'Press ⌘C' : 'Copy'}
      </button>
    </span>
  );
}
