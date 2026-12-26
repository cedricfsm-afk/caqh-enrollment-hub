/** What this computer and browser are, for wording and the browser warning. No record depends on it. */

type Brands = { userAgentData?: { platform?: string } };

export const isMac = (): boolean => /mac/i.test((navigator as Navigator & Brands).userAgentData?.platform || navigator.platform || navigator.userAgent);

export const isWindows = (): boolean => /^win/i.test((navigator as Navigator & Brands).userAgentData?.platform || navigator.platform || '');

/** Edge also calls itself Chrome, so it is asked first. */
export const browserName = (): string => {
  const ua = navigator.userAgent;
  return /\bEdg\//.test(ua) ? 'Edge' : /\bChrome\//.test(ua) ? 'Chrome' : 'Your browser';
};

export const copyKeys = (): string => (isMac() ? '⌘C' : 'Ctrl+C');

/** iPads call themselves a Mac, but a Mac has no touch screen. */
export const isPhone = (): boolean => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (isMac() && navigator.maxTouchPoints > 1);

/** Chrome, Edge and their relatives on a computer. Others may erase a site's records, and can't save automatic backups. */
export const keepsData = (): boolean => /Chrome\//.test(navigator.userAgent) && !isPhone();
