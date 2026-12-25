// @vitest-environment node
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, PDFArray, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { blankLocation, blankProvider } from '../../../src/core/model/factories';
import type { Payer, StoredFile } from '../../../src/core/model/types';
import { buildPacket, type Cover } from '../../../src/forms/packet/build';
import { neededDocs, packetDocs } from '../../../src/forms/packet/contents';

const provider = { ...blankProvider('p'), provider_type: 'physician' };
const location = { ...blankLocation('l'), service_state: 'TX' };
const payer = (over: Partial<Payer> = {}): Payer => ({ payer_id: 'x', name: 'SAMPLE Plan', category: 'Commercial', preset: 'commercial', is_custom: false, sort_order: 1, ...over });
const file = (file_id: string, doc_type: string, owner_id = 'p'): StoredFile => ({ file_id, owner_type: owner_id === 'p' ? 'provider' : 'location', owner_id, doc_type, file_name: `${file_id}.pdf`, mime: 'application/pdf', size: 1, added_at: '' });

async function pdf(pages: number, size: [number, number] = [612, 792]): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage(size).drawText(`P${i}`, { x: 50, y: 50 });
  return d.save();
}
const shown = (page: PDFPage): string => {
  const c = page.node.Contents();
  const list = c instanceof PDFArray ? c.asArray().map((r) => page.doc.context.lookup(r)) : [c];
  const code = list.map((s) => new TextDecoder('latin1').decode(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : new Uint8Array())).join('\n');
  return [...code.matchAll(/<([0-9A-F]+)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')).join('|');
};
const cover: Cover = { title: 'Enrollment packet', facts: [['To', 'SAMPLE Plan'], ['Request', '']], note: '', date: '2026-12-24' };

describe('what a packet needs', () => {
  it('asks for what the payer, the rules and the checklist want, on file or not', () => {
    const own = payer({ required_docs: ['CV'] });
    expect(neededDocs(provider, location, own, {})).toContain('CV');
    const tm = neededDocs({ ...provider, documents: [{ doc_type: 'W-9', file_present: true, expires_on: null, verified_at: null }] }, location, payer({ payer_id: 'superior' }), {});
    expect(tm).toEqual(expect.arrayContaining(['W-9', 'IRS CP-575/147C', 'EFT / Voided Check']));
    expect(neededDocs(null, { ...location, facility_type: 'fac_lab' }, null, {})).toContain('CLIA Certificate');
  });

  it('uses the newest file, takes group papers from the group, and lists the rest after', () => {
    const files = [file('new', 'CV'), file('old', 'CV'), file('w9', 'W-9', 'l'), file('extra', 'Photo ID')];
    const list = packetDocs({ provider: { ...provider, documents: [{ doc_type: 'CV', file_present: true, expires_on: '2026-01-01', verified_at: null }] }, location, files, today: '2026-12-24', needed: ['CV', 'W-9', 'DEA Certificate'] });
    expect(list.map((d) => [d.key, d.needed, d.expired])).toEqual([['new', true, true], ['w9', true, false], ['none:DEA Certificate', true, false], ['old', false, true], ['extra', false, false]]);
    expect(list[1].owner).toEqual({ owner_type: 'location', owner_id: 'l' });
  });
});

describe('one PDF', () => {
  it('puts the parts in order and says on which page each starts', async () => {
    const out = await buildPacket(cover, [{ title: 'Form', mime: 'application/pdf', bytes: await pdf(3) }, { title: 'CV', mime: 'application/pdf', bytes: await pdf(1, [400, 400]) }]);
    const d = await PDFDocument.load(out.bytes);
    expect(out).toMatchObject({ pages: 5, skipped: [] });
    expect(d.getPage(4).getSize()).toEqual({ width: 400, height: 400 });
    expect(shown(d.getPage(0))).toContain('In this packet|Page|Form|2-4|CV|5');
    expect(shown(d.getPage(0))).not.toContain('Request');
  });

  it('counts a long cover right', async () => {
    const one = await pdf(1);
    const out = await buildPacket(cover, Array.from({ length: 60 }, (_, i) => ({ title: `Doc ${i}`, mime: 'application/pdf', bytes: one })));
    const d = await PDFDocument.load(out.bytes);
    const covers = out.pages - 60;
    expect(covers).toBeGreaterThan(1);
    expect(shown(d.getPage(0))).toContain(`Doc 0|${covers + 1}|`);
  });

  it('keeps what was typed in a fillable attachment', async () => {
    const d = await PDFDocument.create();
    const box = d.getForm().createTextField('Name');
    box.addToPage(d.addPage());
    box.setText('SAMPLE Value');
    const out = await PDFDocument.load((await buildPacket(null, [{ title: 'W-9', mime: 'application/pdf', bytes: await d.save() }])).bytes);
    expect(out.getPageCount()).toBe(1);
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    expect(out.getPage(0).node.Resources()?.has(PDFName.of('XObject'))).toBe(true);
  });

  it('leaves out a broken file and says which', async () => {
    const good = { title: 'Good', mime: 'application/pdf', bytes: await pdf(1) };
    const bad = { title: 'Bad', mime: 'application/pdf', bytes: new Uint8Array([1, 2, 3]) };
    expect(await buildPacket(null, [good, bad])).toMatchObject({ pages: 1, skipped: ['Bad'] });
  });
});
