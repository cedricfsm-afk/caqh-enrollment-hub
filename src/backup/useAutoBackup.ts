import { useEffect } from 'react';
import { runAuto } from './auto';

const CHECK_MS = 60_000;

/** Runs while unlocked: right after Unlock (when Chrome may ask for the folder), every minute, and on wake. */
export function useAutoBackup(): void {
  useEffect(() => {
    void runAuto({ ask: true });
    const check = () => void runAuto();
    const t = window.setInterval(check, CHECK_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
}
