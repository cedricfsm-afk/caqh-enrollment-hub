import { useEffect } from 'react';
import { lock } from '../core/crypto/keyring';

export const IDLE_LOCK_MS = 15 * 60 * 1000;
const EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;
const CHECK_MS = 30_000;

/**
 * Locks after IDLE_LOCK_MS with no user input. Timers can stall
 * while a Mac sleeps, so the wall clock is also checked on wake/focus and every 30 s.
 */
export function useIdleLock(ms = IDLE_LOCK_MS, lockNow: () => void = lock): void {
  useEffect(() => {
    let last = Date.now();
    let t = setTimeout(lockNow, ms);
    const check = () => {
      if (Date.now() - last >= ms) lockNow();
    };
    const reset = () => {
      check(); // input right after waking must not extend an expired session
      last = Date.now();
      clearTimeout(t);
      t = setTimeout(lockNow, ms);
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
  }, [ms, lockNow]);
}
