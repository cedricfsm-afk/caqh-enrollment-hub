import { useEffect } from 'react';
import { lock } from '../crypto/keyring';

export const IDLE_LOCK_MS = 15 * 60 * 1000;
const EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;

/** Locks the keyring after IDLE_LOCK_MS with no user input. */
export function useIdleLock(ms = IDLE_LOCK_MS): void {
  useEffect(() => {
    let t = setTimeout(lock, ms);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(lock, ms);
    };
    EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(t);
      EVENTS.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [ms]);
}
