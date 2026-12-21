import { describe, expect, it } from 'vitest';
import { fillCsv, parseCsv } from '../../src/sheetform/csv';

describe('csv templates', () => {
  it('parses quotes, embedded line breaks, BOM and CRLF', () => {
    const d = parseCsv('\uFEFFLast Name,"Location Designation\r\nPrimary or Secondary","Say ""hi"""\r\n,,\r\n');
    expect(d.bom).toBe(true);
    expect(d.eol).toBe('\r\n');
    expect(d.delimiter).toBe(',');
    expect(d.rows).toEqual([['Last Name', 'Location Designation\r\nPrimary or Secondary', 'Say "hi"'], ['', '', '']]);
  });

  it('detects ; and tab delimiters', () => {
    expect(parseCsv('a;b;c\n').delimiter).toBe(';');
    expect(parseCsv('a\tb\n').delimiter).toBe('\t');
  });

  it('fills rows under the header, keeps the header and neutralizes formula-looking text', () => {
    const d = parseCsv('Title row\nLast,First,Notes\n');
    const out = fillCsv(d, new Map([[2, new Map([[0, 'Doe, Jr'], [1, 'Ann'], [2, '=HYPERLINK("x")']])], [3, new Map([[1, 'Bo']])]]));
    expect(out).toBe('Title row,,\nLast,First,Notes\n"Doe, Jr",Ann,"\'=HYPERLINK(""x"")"\n,Bo,\n');
  });
});
