import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from './icons';

export interface SearchOption { value: string; label: string; /** Extra words to find it by, not shown. */ find?: string }
export interface SearchGroup { label: string; options: SearchOption[] }

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Groups with only the options that have every typed word, in any order. */
export function searchOptions(groups: SearchGroup[], typed: string): SearchGroup[] {
  const need = words(typed).split(' ').filter(Boolean);
  if (!need.length) return groups;
  return groups.map((g) => ({ ...g, options: g.options.filter((o) => { const hay = words(`${o.label} ${o.find ?? ''} ${g.label}`); return need.every((w) => hay.includes(w)); }) }))
    .filter((g) => g.options.length);
}

/**
 * A drop-down to type in. Click to see the whole list, type to narrow it, arrows and Enter (or a click) to pick.
 * Leaving the box or Esc keeps the choice it had. The list is only built while open, so a page can hold 1,000 of these.
 */
export function SearchSelect({ label, value, text, groups, onChange }: {
  label: string;
  value: string;
  /** What the closed box shows for `value`. */
  text: string;
  /** Called only while open. */
  groups: () => SearchGroup[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const all = open ? groups() : [];
  const shown = searchOptions(all, typed ?? '');
  const flat = shown.flatMap((g) => g.options);
  const at = Math.min(active, flat.length - 1);

  useEffect(() => {
    if (open) list.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [open, at, typed]);

  const show = () => {
    if (open) return;
    const box = input.current!.getBoundingClientRect();
    setUp(window.innerHeight - box.bottom < 320 && box.top > window.innerHeight / 2);
    setActive(Math.max(0, groups().flatMap((g) => g.options).findIndex((o) => o.value === value)));
    setOpen(true);
    input.current!.select();
  };
  const close = () => { setOpen(false); setTyped(null); };
  const pick = (o: SearchOption | undefined) => {
    if (!o) return;
    close();
    if (o.value !== value) onChange(o.value);
  };
  const type = (t: string) => {
    show();
    setTyped(t);
    // The first name that starts with the typed text is the likeliest one.
    const hits = searchOptions(groups(), t).flatMap((g) => g.options);
    setActive(t.trim() ? Math.max(0, hits.findIndex((o) => words(o.label).startsWith(words(t)))) : 0);
  };

  let n = -1;
  return (
    <span className="search-select" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
      <input ref={input} type="text" role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} aria-autocomplete="list"
        aria-activedescendant={open && flat[at] ? `${id}-${at}` : undefined} autoComplete="off" spellCheck={false} data-value={value}
        className={value ? undefined : 'blank'} value={typed ?? text} title={open ? undefined : text} placeholder={open ? 'Type to search' : undefined}
        onClick={show} onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) show();
            else setActive(Math.max(0, Math.min(flat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Enter' && open) { e.preventDefault(); pick(flat[at]); }
          else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
        }} />
      <ChevronDown />
      {open && (
        <div ref={list} id={id} role="listbox" aria-label={label} className={up ? 'search-list up' : 'search-list'} onMouseDown={(e) => e.preventDefault()}>
          {shown.map((g) => (
            <div key={g.label} role="group" aria-label={g.label || 'General'}>
              {g.label && <div className="search-group" aria-hidden="true">{g.label}</div>}
              {g.options.map((o) => {
                const i = ++n;
                return (
                  <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} data-active={i === at || undefined}
                    onMouseMove={() => { if (i !== at) setActive(i); }} onClick={() => pick(o)}>{o.label}</div>
                );
              })}
            </div>
          ))}
          {!flat.length && <p className="hint" role="status">Nothing matches. Try a shorter word.</p>}
        </div>
      )}
    </span>
  );
}
