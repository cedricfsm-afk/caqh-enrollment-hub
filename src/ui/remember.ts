import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

/** Filters, searches and open rows, kept while the app is open so a screen looks the same when the user comes back. */
const kept = new Map<string, unknown>();

/** `useState` that starts from the last value this screen had. In memory only: a reload starts fresh. */
export function useRemembered<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial instanceof Function ? initial() : initial));
  useEffect(() => { kept.set(key, value); }, [key, value]);
  return [value, setValue];
}

/** Sets what a screen will show when it opens next, e.g. a filter. */
export const preset = (key: string, value: unknown): void => void kept.set(key, value);

export const forgetScreens = (): void => kept.clear();
