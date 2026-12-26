import { db } from '../core/db/db';
import { isMac, isPhone, isWindows } from '../ui/device';
import { APP_VERSION } from '../version';

const KEY = 'last_error';

/**
 * Remembers the last error for the problem report: its kind and the places in the code, never its message.
 * A message can quote what someone typed, and a report must not hold names or numbers.
 */
export function noteError(error: unknown): void {
  const e = error instanceof Error ? error : null;
  const kind = e && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : 'Error';
  const places = (e?.stack ?? '').split('\n').filter((l) => /^\s*at |@/.test(l))
    .flatMap((l) => /([\w-]+(?:\.[\w-]+)*\.(?:m?js|tsx?))(?:\?[^:]*)?:(\d+):(\d+)\)?$/.exec(l.trim())?.slice(1).join(':') ?? []).slice(0, 6);
  try {
    sessionStorage.setItem(KEY, `${kind}${places.length ? ` at ${places.join(', ')}` : ''}`);
  } catch { /* the report then has no error line */ }
}

/** Errors outside a screen, e.g. a save that failed. */
export function watchErrors(): void {
  window.addEventListener('error', (e) => { if (e.error) noteError(e.error); });
  window.addEventListener('unhandledrejection', (e) => noteError(e.reason));
}

const lastError = (): string => {
  try { return sessionStorage.getItem(KEY) ?? 'none since the app was opened'; } catch { return 'unknown'; }
};

function browser(): string {
  const m = /\b(Edg|OPR|Firefox)\/(\d+)/.exec(navigator.userAgent) ?? /(Chrome)\/(\d+)/.exec(navigator.userAgent) ?? /(Safari)\/(\d+)/.exec(navigator.userAgent);
  const name = m && ({ Edg: 'Edge', OPR: 'Opera' }[m[1]] ?? m[1]);
  return `${m ? `${name} ${m[2]}` : 'Unknown browser'} on ${isPhone() ? 'a phone or tablet' : isMac() ? 'Mac' : isWindows() ? 'Windows' : 'another system'}`;
}

const COUNTED = ['providers', 'locations', 'enrollments', 'payers', 'logins', 'doc_files', 'audit_log'] as const;
const WORDS: Record<(typeof COUNTED)[number], string> = {
  providers: 'providers', locations: 'facilities', enrollments: 'enrollments', payers: 'payers', logins: 'logins', doc_files: 'attached files', audit_log: 'audit log entries',
};

export async function problemReport(now = new Date()): Promise<string> {
  const counts = await Promise.all(COUNTED.map(async (t) => `${await db.table(t).count()} ${WORDS[t]}`)).then((c) => c.join(', '), () => 'could not be counted');
  return [
    'ProviderKeep problem report',
    `Made: ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `Version: ${APP_VERSION}`,
    `Browser: ${browser()}`,
    `Installed as an app: ${window.matchMedia?.('(display-mode: standalone)').matches ? 'yes' : 'no'}`,
    `Window: ${window.innerWidth} x ${window.innerHeight}`,
    `Records: ${counts}`,
    `Last error: ${lastError()}`,
  ].join('\n');
}
