import { describe, expect, it } from 'vitest';
import { normalizeSsn } from '../../../src/core/model/ssn';

describe('normalizeSsn', () => {
  it('strips dashes and spaces', () => {
    expect(normalizeSsn('123-45-6789')).toBe('123456789');
    expect(normalizeSsn(' 123 45 6789 ')).toBe('123456789');
  });
  it('rejects wrong length or non-digits', () => {
    expect(normalizeSsn('12345678')).toBeNull();
    expect(normalizeSsn('1234567890')).toBeNull();
    expect(normalizeSsn('12345678a')).toBeNull();
    expect(normalizeSsn('')).toBeNull();
  });
  it('rejects invalid area, group and serial numbers', () => {
    expect(normalizeSsn('000-00-0000')).toBeNull();
    expect(normalizeSsn('000-12-3456')).toBeNull();
    expect(normalizeSsn('666-12-3456')).toBeNull();
    expect(normalizeSsn('912-34-5678')).toBeNull();
    expect(normalizeSsn('123-00-4567')).toBeNull();
    expect(normalizeSsn('123-45-0000')).toBeNull();
  });
});
