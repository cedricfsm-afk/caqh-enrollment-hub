import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { forgetScreens } from '../ui/remember';
import { confirmDiscard } from '../ui/unsaved';

export type View = 'today' | 'facility' | 'workspace' | 'logins' | 'expirations' | 'payers' | 'forms' | 'audit';
export type FormChoice = 'report' | 'pdf' | 'sheet' | 'roster' | 'find' | 'packet' | 'letters';

/** Where the user is: enough to open the same screen again. Holds ids only, never names. */
export interface Place { view: View; locationId: string; providerId: string; form: FormChoice }
type Scroll = Record<string, number>;
interface Stop { place: Place; scroll?: Scroll }

const HOME: Place = { view: 'workspace', locationId: '', providerId: '', form: 'pdf' };

// The trail outlives the Workspace, so unlocking returns to the same place.
let trail: Array<Stop | undefined> = [];
let at = 0;
/** Last scroll of each screen, for coming back by a tab instead of by Back. */
const seen = new Map<string, Scroll>();

const screenKey = (p: Place) => `${p.view}|${p.view === 'workspace' ? p.providerId : p.view === 'facility' ? p.locationId : p.view === 'forms' ? p.form : ''}`;
const same = (a: Place, b: Place) => a.view === b.view && a.locationId === b.locationId && a.providerId === b.providerId && a.form === b.form;

/** This app's part of the browser history entry. */
const stored = (state: unknown): { at: number; place: Place } | undefined => (state as { place?: { at: number; place: Place } } | null)?.place;
const store = (how: 'pushState' | 'replaceState') => window.history[how]({ place: { at, place: trail[at]!.place } }, '');

function start(): Place {
  const s = stored(window.history.state);
  if (!s) {
    trail = [{ place: HOME }];
    at = 0;
    seen.clear();
    forgetScreens();
  } else if (trail[s.at]) at = s.at;
  else {
    // After a reload only the current entry is known. The browser still holds the others.
    trail = [];
    at = s.at;
    trail[at] = { place: s.place };
  }
  return trail[at]!.place;
}

/** Everything that scrolls. A screen has only some of these. */
const SCROLLERS = ['.view:not([hidden])', '.view:not([hidden]) > *', '.hub-panel:not([hidden])', '.hub-panel:not([hidden]) > *', '.panes', '.sidebar', '.center', '.right'];

function readScroll(root: HTMLElement): Scroll {
  const out: Scroll = {};
  for (const s of SCROLLERS) {
    const top = root.querySelector(s)?.scrollTop;
    if (top) out[s] = top;
  }
  return out;
}

const HANDS_ON = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** How long a page must keep its height before its spot counts as reached. */
const SETTLED_MS = 400;

/**
 * Scrolls back once the data is on screen, and holds the spot until the page stops growing: cards
 * above that load late would push it down. Gives up after 2 seconds, or as soon as the user takes over.
 * The answer stops it and gives the spots it was still holding, so leaving early never saves a half-loaded page.
 */
function restoreScroll(root: HTMLElement, scroll: Scroll): () => Scroll {
  const left = new Map(Object.entries(scroll));
  const until = performance.now() + 2000;
  const steady = new Map<string, { height: number; since: number }>();
  let frame = 0;
  const held = new Set<HTMLElement>();
  const stop = (): Scroll => {
    cancelAnimationFrame(frame);
    HANDS_ON.forEach((e) => window.removeEventListener(e, stop, true));
    held.forEach((el) => { el.style.overflowAnchor = ''; });
    const rest = Object.fromEntries(left);
    left.clear();
    return rest;
  };
  const step = () => {
    const now = performance.now();
    for (const [s, top] of left) {
      const el = root.querySelector<HTMLElement>(s);
      if (!el) continue;
      // The browser moves the page itself when something above grows. Not while the spot is held.
      if (!held.has(el)) { held.add(el); el.style.overflowAnchor = 'none'; }
      if (Math.abs(el.scrollTop - top) >= 2) el.scrollTop = top;
      const last = steady.get(s);
      if (Math.abs(el.scrollTop - top) >= 2 || last?.height !== el.scrollHeight) steady.set(s, { height: el.scrollHeight, since: now });
      else if (now - last.since > SETTLED_MS) left.delete(s);
    }
    if (!left.size || now > until) { stop(); return; }
    frame = requestAnimationFrame(step);
  };
  HANDS_ON.forEach((e) => window.addEventListener(e, stop, true));
  frame = requestAnimationFrame(step);
  return stop;
}

/** Back closes an open dialog first, the same way Esc does. True when one was open. */
function closeDialog(root: HTMLElement): boolean {
  const open = [...root.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((d) => !d.closest('[hidden]')).pop();
  open?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return !!open;
}

/**
 * Keeps track of the places the user has been. Uses the browser's own history, so the Back button of
 * the browser, its shortcuts and the trackpad swipe do the same as the buttons in the top bar.
 */
export function usePlaces(ref: RefObject<HTMLElement | null>, onMove: () => void) {
  const [place, setPlace] = useState<Place>(start);
  const stopRestore = useRef<() => Scroll>(() => ({}));
  const moved = useRef(onMove);
  useEffect(() => { moved.current = onMove; });

  const leaveSpot = useCallback((root: HTMLElement | null) => {
    if (!root) return;
    const scroll = { ...readScroll(root), ...stopRestore.current() };
    trail[at]!.scroll = scroll;
    seen.set(screenKey(trail[at]!.place), scroll);
  }, []);
  const restore = useCallback((scroll: Scroll | undefined) => {
    stopRestore.current();
    if (ref.current && scroll) stopRestore.current = restoreScroll(ref.current, scroll);
  }, [ref]);

  /** Opens a place. `top` skips the remembered scroll, for links that point at something. */
  const go = useCallback((patch: Partial<Place>, { top = false } = {}) => {
    const from = trail[at]!.place;
    const next = { ...from, ...patch };
    if (same(from, next)) return;
    leaveSpot(ref.current);
    trail = [...trail.slice(0, at + 1), { place: next }];
    at += 1;
    store('pushState');
    setPlace(next);
    // Picking another provider in the list keeps the scroll, so the same section can be compared.
    const newScreen = from.view !== next.view || from.form !== next.form;
    if (newScreen && !top) restore(seen.get(screenKey(next)));
  }, [leaveSpot, ref, restore]);

  /** Corrects the current place without adding a step, e.g. when its provider was deleted. */
  const correct = useCallback((patch: Partial<Place>) => {
    const next = { ...trail[at]!.place, ...patch };
    trail[at] = { ...trail[at]!, place: next };
    store('replaceState');
    setPlace(next);
  }, []);

  useEffect(() => {
    if (!stored(window.history.state)) store('replaceState');
    let undoing = false;
    const onPop = (e: PopStateEvent) => {
      const to = stored(e.state);
      if (!to || !ref.current) return;
      if (undoing) { undoing = false; return; }
      const steps = to.at - at;
      if (!steps) return;
      if (closeDialog(ref.current)) {
        undoing = true;
        window.history.go(-steps);
        return;
      }
      // A box saves when the user leaves it. The keyboard shortcut and the swipe do not leave it by themselves.
      (document.activeElement as HTMLElement | null)?.blur?.();
      // It may hold something that can't be saved, like a date that isn't one.
      if (!confirmDiscard()) {
        undoing = true;
        window.history.go(-steps);
        return;
      }
      leaveSpot(ref.current);
      at = to.at;
      trail[at] ??= { place: to.place };
      moved.current();
      setPlace(trail[at]!.place);
      restore(trail[at]!.scroll);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [leaveSpot, ref, restore]);

  // Locking takes the whole screen away: note the spot first, and return to it after.
  useLayoutEffect(() => {
    const root = ref.current;
    restore(trail[at]!.scroll);
    return () => leaveSpot(root);
  }, [leaveSpot, ref, restore]);

  /** The places the two buttons lead to. `true`: there is one, but it is not known after a reload. */
  const backTo: Place | true | undefined = at > 0 ? trail[at - 1]?.place ?? true : undefined;
  const forwardTo: Place | undefined = trail[at + 1]?.place;
  return { place, go, correct, backTo, forwardTo };
}
