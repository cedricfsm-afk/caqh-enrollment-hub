/** What this computer and browser are, for wording only. Nothing the app does depends on it. */

type Brands = { userAgentData?: { platform?: string } };

export const isMac = (): boolean => /mac/i.test((navigator as Navigator & Brands).userAgentData?.platform || navigator.platform || navigator.userAgent);

export const isWindows = (): boolean => /^win/i.test((navigator as Navigator & Brands).userAgentData?.platform || navigator.platform || '');

/** Edge also calls itself Chrome, so it is asked first. */
export const browserName = (): string => {
  const ua = navigator.userAgent;
  return /\bEdg\//.test(ua) ? 'Edge' : /\bChrome\//.test(ua) ? 'Chrome' : 'Your browser';
};

export const copyKeys = (): string => (isMac() ? '⌘C' : 'Ctrl+C');
