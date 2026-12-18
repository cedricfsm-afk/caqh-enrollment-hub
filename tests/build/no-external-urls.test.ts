import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Namespace / license / doc strings that are never fetched at runtime.
// Every addition must be a string the app cannot request.
const ALLOW = [
  /^http:\/\/www\.w3\.org\//,
  /^https:\/\/github\.com\/mozilla\/pdf\.js/,
  /^https:\/\/bit\.ly\/wb-precache$/, // workbox error-message doc link
  /^https:\/\/tinyurl\.com\/y2uuvskb$/, // Dexie error-message doc link
  /^http:\/\/bit\.ly\/2kdckMn$/, // Dexie error-message doc link
  /^https?:\/\/(react\.dev|reactjs\.org)\/(errors|link)/,
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('production build', () => {
  it('contains no external URLs', () => {
    expect(existsSync('dist'), 'run npm run build first').toBe(true);
    const offenders: string[] = [];
    for (const f of walk('dist').filter((f) => /\.(js|mjs|css|html|webmanifest)$/.test(f))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
        if (!ALLOW.some((re) => re.test(m[0]))) offenders.push(`${f}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
