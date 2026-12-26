import { useEffect } from 'react';

export const IDLE_LOCK_MS = 4 * 3_600_000;
const EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;
const CHECK_MS = 30_000;

/**
 * Calls `onIdle` after IDLE_LOCK_MS with no user input, with the time of the last input. It can be called again
 * while still idle. Timers can stall while a Mac sleeps, so the wall clock is also checked on wake/focus and every 30 s.
 */
export function useIdleLock(onIdle: (last: number) => void, ms = IDLE_LOCK_MS): void {
  useEffect(() => {
    let last = Date.now();
    const idle = () => onIdle(last);
    let t = setTimeout(idle, ms);
    const check = () => {
      if (Date.now() - last >= ms) idle();
    };
    const reset = () => {
      check(); // input right after waking must not extend an expired session
      last = Date.now();
      clearTimeout(t);
      t = setTimeout(idle, ms);
    };
    const iv = setInterval(check, CHECK_MS);
    EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      EVENTS.forEach((e) => window.removeEventListener(e, reset));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [ms, onIdle]);
}
