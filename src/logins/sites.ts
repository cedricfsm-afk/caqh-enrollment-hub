/** Sites offered while typing. Links are opened only when the user clicks; the app never requests them. */
export interface KnownSite { name: string; url: string; medicare?: true }
export const KNOWN_SITES: KnownSite[] = [
  { name: 'CAQH', url: 'https://proview.caqh.org/Login?Type=PO' },
  { name: 'PECOS', url: 'https://pecos.cms.hhs.gov/pecos/login.do', medicare: true },
  { name: 'NPPES', url: 'https://nppes.cms.hhs.gov/login', medicare: true },
  { name: 'CMS I&A', url: 'https://nppes.cms.hhs.gov/IAWeb/login.do', medicare: true },
  { name: 'Availity', url: 'https://www.availity.com/Essentials' },
  { name: 'UHC Provider Portal', url: 'https://www.uhcprovider.com/portal' },
];
export const knownSite = (name: string): KnownSite | undefined => KNOWN_SITES.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());

/** A web address that is safe to open, or '' for anything else (blank, a typo, a script). Adds https:// when it is missing. */
export function cleanUrl(text: string): string {
  const t = text.trim();
  if (!t) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.username ? u.href : '';
  } catch {
    return '';
  }
}
