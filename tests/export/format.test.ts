import { describe, expect, it } from 'vitest';
import { coverageLimits, neutralize, toCsv, toTsv, yn } from '../../src/export/format';

describe('export formatting', () => {
  it('maps Yes/No to Y/N', () => {
    expect([yn('Yes'), yn('No'), yn('')]).toEqual(['Y', 'N', '']);
  });
  it('formats coverage limits', () => {
    expect(coverageLimits('1000000', '3000000')).toBe('$1,000,000/$3,000,000');
    expect(coverageLimits('', '3000000')).toBe('$3,000,000');
    expect(coverageLimits('1M', '')).toBe('1M');
  });
  it('quotes CSV cells with commas, quotes and line breaks; CRLF line ends', () => {
    expect(toCsv(['A', 'B'], [['x, y', 'say "hi"'], ['line\nbreak', 'plain']]))
      .toBe('A,B\r\n"x, y","say ""hi"""\r\n"line\nbreak",plain\r\n');
  });
  it('marks a file with accents as UTF-8, so Excel on Windows reads the names right', () => {
    expect(toCsv(['Name'], [['Muñoz']])).toBe('\uFEFFName\r\nMuñoz\r\n');
    expect(toCsv(['Name'], [['Munoz']])).toBe('Name\r\nMunoz\r\n');
  });
  it('neutralizes formula-looking cells but keeps negative numbers', () => {
    expect(neutralize('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(neutralize('+1')).toBe(`'+1`);
    expect(neutralize('@cmd')).toBe(`'@cmd`);
    expect(neutralize('-2+3')).toBe(`'-2+3`);
    expect(neutralize('-5')).toBe('-5');
    expect(neutralize('***-**-2222')).toBe('***-**-2222');
  });
  it('TSV flattens tabs and line breaks inside cells', () => {
    expect(toTsv(['A', 'B'], [['a\tb', 'c\r\nd']])).toBe('A\tB\na b\tc d');
  });
});
