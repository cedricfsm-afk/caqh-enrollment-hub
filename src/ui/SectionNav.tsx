import { useEffect, useRef, useState } from 'react';

interface Stop { label: string; target: HTMLElement }

/**
 * "Jump to" buttons for a long screen. Reads the section labels (`data-jump`) that are really there,
 * so a section that is hidden or added later is never listed wrongly.
 * Put it in the sticky header (`jump-head`) of an element with the class `has-jump`.
 */
export function SectionNav({ label }: { label: string }) {
  const ref = useRef<HTMLElement>(null);
  const [stops, setStops] = useState<Stop[]>([]);

  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>('.has-jump');
    if (!root) return;
    const read = () => {
      const next = [...root.querySelectorAll<HTMLElement>('[data-jump]')].map((el) => ({
        label: el.dataset.jump!, target: el.closest<HTMLElement>('section, fieldset, .form-section') ?? el,
      }));
      setStops((cur) => (cur.length === next.length && cur.every((s, i) => s.label === next[i].label && s.target === next[i].target) ? cur : next));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  // The sticky header covers the top of the page: tell the CSS how much, so nothing lands under it.
  useEffect(() => {
    const head = ref.current?.closest<HTMLElement>('.jump-head'), root = ref.current?.closest<HTMLElement>('.has-jump');
    if (!head || !root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => root.style.setProperty('--jump-h', `${head.offsetHeight}px`));
    ro.observe(head);
    return () => ro.disconnect();
  }, []);

  const go = (el: HTMLElement) => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView?.({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    // Short ring, so the eye finds the section even when it was already on screen.
    el.classList.remove('jumped');
    void el.offsetWidth;
    el.classList.add('jumped');
  };

  return (
    <nav ref={ref} className="section-nav" aria-label={label}>
      {stops.map((s, i) => <button key={`${s.label}${i}`} type="button" aria-label={`Go to ${s.label}`} onClick={() => go(s.target)}>{s.label}</button>)}
    </nav>
  );
}
