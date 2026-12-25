import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN_SITES } from '../../src/screens/logins/sites';
import { FORM_CATALOG } from '../../src/forms/finder/catalog';

// Namespace / license / doc strings that are never fetched at runtime.
// Every addition must be a string the app cannot request.
const ALLOW = [
  /^http:\/\/www\.w3\.org\//,
  /^https:\/\/github\.com\/mozilla\/pdf\.js/,
  /^https:\/\/bit\.ly\/wb-precache$/, // workbox error-message doc link
  /^https:\/\/tinyurl\.com\/y2uuvskb$/, // Dexie error-message doc link
  /^http:\/\/bit\.ly\/2kdckMn$/, // Dexie error-message doc link
  /^https?:\/\/(react\.dev|reactjs\.org)\/(errors|link)/,
  // pdf.js: XML namespace identifiers for XFA/XMP parsing, its license header,
  // and placeholder strings used only to test URL parsing. None is requested.
  /^http:\/\/ns\.adobe\.com\/(xdp\/|xdp\/pdf\/|xfdf\/|xmpmeta\/)$/,
  /^http:\/\/www\.xfa\.org\/schema\/[a-z-]+\/(1\.0\/)?$/,
  /^http:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0$/,
  /^http:\/\/example\.com$/,
  /^https:\/\/foo\.bar$/,
  /^http:\/\/\$\{e\}$/,
  // Phase 5: error-message doc links in pdf-lib, JSZip and the bundler's CJS require shim.
  /^https:\/\/github\.com\/Hopding\/pdf-lib$/,
  /^https:\/\/stuk\.github\.io\/jszip\/documentation\//,
  /^https:\/\/rolldown\.rs\/in-depth\/bundling-cjs#require-external-modules$/,
  // NPI Registry helper: a plain link the user clicks (opens in a new tab). The app never requests it and adds no data to it.
  /^https:\/\/npiregistry\.cms\.hhs\.gov\/search$/,
  // Verification log: plain links to lookup pages, opened only on a click, with no data in them.
  /^https:\/\/www\.ncsbn\.org\/nursys$/,
  /^https:\/\/www\.abms\.org\/verify-certification\/$/,
  // Monthly checks: plain links to the pages where the user downloads the government lists. The app never requests them.
  /^https:\/\/oig\.hhs\.gov\/exclusions\/exclusions_list\.asp$/,
  /^https:\/\/exclusions\.oig\.hhs\.gov\/$/,
  /^https:\/\/sam\.gov\/data-services\/Exclusions$/,
  /^https:\/\/data\.cms\.gov\/provider-characteristics\/medicare-provider-supplier-enrollment\/revalidation-due-date-list$/,
  // Logins: puts https:// before a link the user typed without it. Opened only on click.
  /^https:\/\/\$\{\w+\}$/,
  // Status report: XML namespace names inside the .xlsx it writes.
  /^http:\/\/schemas\.openxmlformats\.org\//,
];

// Find a Form: plain links to payers' own forms. The user clicks them (new tab); the app never requests them.
const FORM_LINKS = new Set(FORM_CATALOG.map((f) => f.url));
// Logins: links to the sign-in pages, same rule.
const LOGIN_LINKS = new Set(KNOWN_SITES.map((s) => s.url));

function newestMtime(dir: string): number {
  return Math.max(...walk(dir).map((f) => statSync(f).mtimeMs));
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('production build', () => {
  it('contains no external URLs', () => {
    expect(existsSync('dist'), 'run npm run build first').toBe(true);
    // A stale dist/ would let new dependencies slip past this scan.
    expect(statSync('dist/index.html').mtimeMs, 'dist/ is older than src/: run npm run build').toBeGreaterThan(newestMtime('src'));
    const offenders: string[] = [];
    for (const f of walk('dist').filter((f) => /\.(js|mjs|css|html|webmanifest)$/.test(f))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
        if (!FORM_LINKS.has(m[0]) && !LOGIN_LINKS.has(m[0]) && !ALLOW.some((re) => re.test(m[0]))) offenders.push(`${f}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
