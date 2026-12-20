import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CSP =
  "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'";

describe('index.html', () => {
  it('declares the exact Content-Security-Policy', () => {
    const html = readFileSync('index.html', 'utf8');
    const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
    expect(m?.[1]).toBe(CSP);
  });
});
