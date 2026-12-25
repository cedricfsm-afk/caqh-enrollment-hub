import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { columnsOf, detectFirstDataRow, detectHeaderRow } from '../../src/forms/sheet/detect';
import { colIndex, colLetter, fillXlsx, inspectXlsx, type CellWrites } from '../../src/files/xlsx';
import { HEADERS, STYLES_XML, makeRosterXlsx } from '../forms/sheet/fixture';

const roster = async (bytes: Uint8Array) => {
  const r = await inspectXlsx(bytes);
  if (!r.ok) throw new Error(r.reason);
  return r.sheets.find((s) => s.name === 'Roster & Locations')!;
};
const writes = (rows: Record<number, Record<string, string>>): CellWrites =>
  new Map(Object.entries(rows).map(([r, c]) => [Number(r), new Map(Object.entries(c).map(([l, v]) => [colIndex(l), v]))]));

describe('column letters', () => {
  it('round-trips', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(colLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    for (const i of [0, 9, 26, 210, 16383]) expect(colIndex(colLetter(i))).toBe(i);
  });
});

describe('inspectXlsx', () => {
  it('lists sheets, hidden flag and first rows (shared, rich and inline strings; formulas blank)', async () => {
    const r = await inspectXlsx(await makeRosterXlsx());
    if (!r.ok) throw new Error('not ok');
    expect(r.sheets.map((s) => [s.name, s.path, s.hidden])).toEqual([
      ['Read Me', 'xl/worksheets/sheet1.xml', false],
      ['Roster & Locations', 'xl/worksheets/sheet2.xml', false],
      ['Lists', 'xl/worksheets/sheet3.xml', true],
    ]);
    expect(r.sheets[0].head[1][0]).toBe('Only list providers you are adding.');
    const s = r.sheets[1];
    expect(s.head[0][0]).toBe('Version 1');
    expect(s.head[1]).toEqual(HEADERS);
    expect(s.head[2]).toEqual(['Please do not submit a full roster.']); // E3 is a formula
    expect(detectHeaderRow(s.head)).toBe(2);
    expect(detectFirstDataRow(s.head, 2)).toBe(4);
    expect(columnsOf(s.head, 2, colLetter)[12]).toEqual({ letter: 'M', index: 12, header: '* Zipcode (5 or 9 Digits)' });
  });

  it('handles prefixed (x:) markup too', async () => {
    const s = await roster(await makeRosterXlsx({ prefix: 'x:' }));
    expect(s.head[1]).toEqual(HEADERS);
  });

  it('rejects non-workbooks and password-protected (OLE) files', async () => {
    expect(await inspectXlsx(new TextEncoder().encode('a,b\n1,2'))).toEqual({ ok: false, reason: 'not_xlsx' });
    expect(await inspectXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toEqual({ ok: false, reason: 'encrypted' });
  });
});

describe('fillXlsx', () => {
  it('writes text cells in place and keeps everything else', async () => {
    const src = await makeRosterXlsx();
    const out = await fillXlsx(src, 'xl/worksheets/sheet2.xml', writes({
      4: { E: 'Ann & <Bo>', H: '04/12/1979', O: 'should skip (formula)' },
      5: { E: 'Second' },
      7: { E: 'New row', N: 'N', G: 'skip G6? no, row 7' },
      6: { G: 'formula here' },
    }), 2);
    const zin = await JSZip.loadAsync(src);
    const zout = await JSZip.loadAsync(out.bytes);
    // Untouched parts are byte-identical.
    for (const f of ['xl/styles.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet3.xml']) {
      expect(await zout.file(f)!.async('string')).toBe(await zin.file(f)!.async('string'));
    }
    expect(await zout.file('xl/styles.xml')!.async('string')).toBe(STYLES_XML);
    expect(out.formulaCells.sort()).toEqual(['G6', 'O4']);
    const xml = await zout.file('xl/worksheets/sheet2.xml')!.async('string');
    expect(xml).toContain('<c r="E4" s="2" t="inlineStr"><is><t xml:space="preserve">Ann &amp; &lt;Bo&gt;</t></is></c>');
    expect(xml).toContain('<c r="O4"><f>IF(E4="","",1)</f>'); // formula kept
    expect(xml).toContain('<row r="7"><c r="E7" s="2" t="inlineStr">'); // new row takes the column style
    expect(xml).toContain('<mergeCell ref="B1:D1"/>');
    expect(xml).toContain('<dataValidation type="list" sqref="J4:J999">');
    expect(xml).toContain('<dimension ref="A1:N7"/>');
    expect(xml.indexOf('<row r="6"')).toBeLessThan(xml.indexOf('<row r="7"'));
    expect(await zout.file('xl/workbook.xml')!.async('string')).toContain('<calcPr calcId="191029" fullCalcOnLoad="1"/>');
    const s = await roster(out.bytes);
    expect(s.head[3][4]).toBe('Ann & <Bo>');
    expect(s.head[3][7]).toBe('04/12/1979');
    expect(s.head[4][4]).toBe('Second');
    expect(s.head[6].slice(4, 14)).toEqual(['New row', '', 'skip G6? no, row 7', '', '', '', '', '', '', 'N']);
    expect(s.head[1]).toEqual(HEADERS);
  });

  it('blank values leave template cells alone', async () => {
    const src = await makeRosterXlsx();
    const out = await fillXlsx(src, 'xl/worksheets/sheet2.xml', writes({ 4: { E: '' } }));
    const xml = await (await JSZip.loadAsync(out.bytes)).file('xl/worksheets/sheet2.xml')!.async('string');
    expect(xml).toContain('<c r="E4" s="2"/>');
  });

  it('grows an Excel table that starts at the header row', async () => {
    const out = await fillXlsx(await makeRosterXlsx({ table: true }), 'xl/worksheets/sheet2.xml', writes({ 9: { E: 'x' } }), 2);
    const t = await (await JSZip.loadAsync(out.bytes)).file('xl/tables/table1.xml')!.async('string');
    expect(t).toContain('ref="A2:N9"><autoFilter ref="A2:N9"/>');
  });

  it('works with prefixed markup', async () => {
    const out = await fillXlsx(await makeRosterXlsx({ prefix: 'x:' }), 'xl/worksheets/sheet2.xml', writes({ 4: { E: 'P' }, 8: { E: 'Q' } }));
    const s = await roster(out.bytes);
    expect(s.head[3][4]).toBe('P');
    expect(s.head[7][4]).toBe('Q');
  });
});
