import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { fmtDate } from '../../core/model/dates';
import { safe, wrap } from '../../files/pdf-text';

export interface PacketPart {
  title: string;
  mime: string;
  bytes: Uint8Array;
}
export interface Cover {
  title: string;
  /** Label and value lines. Blank values are left out. */
  facts: Array<[string, string]>;
  note: string;
  date: string; // YYYY-MM-DD
}
/** Turns a PDF that can't be copied, or a photo, into pictures of its pages. Needs a browser. */
export interface Pictures {
  pdf: (bytes: Uint8Array) => Promise<Uint8Array[]>;
  image: (bytes: Uint8Array, mime: string) => Promise<{ bytes: Uint8Array; mime: string }>;
}
export interface Packet { bytes: Uint8Array; pages: number; /** Parts that could not go in. */ skipped: string[] }

const W = 612, H = 792, M = 54;
const INK = rgb(0.1, 0.13, 0.17), GREY = rgb(0.38, 0.42, 0.48), LINE = rgb(0.82, 0.85, 0.88), BRAND = rgb(0.09, 0.29, 0.45);

/** A picture on its own letter page, turned to fit, never made bigger than it is. */
async function addPicture(doc: PDFDocument, bytes: Uint8Array, mime: string, margin: number): Promise<void> {
  const img = mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const [w, h] = img.width > img.height ? [H, W] : [W, H];
  const k = Math.min((w - 2 * margin) / img.width, (h - 2 * margin) / img.height, 1);
  doc.addPage([w, h]).drawImage(img, { x: (w - img.width * k) / 2, y: (h - img.height * k) / 2, width: img.width * k, height: img.height * k });
}

/** Flattening leaves each page pointing at boxes that are gone, which some readers call an error. */
function dropDead(doc: PDFDocument): void {
  for (const p of doc.getPages()) {
    const list = p.node.Annots();
    for (let i = (list?.size() ?? 0) - 1; i >= 0; i--) if (!list!.lookup(i)) list!.remove(i);
  }
}

/** Adds one part's pages. Throws when the file can't be read at all. */
async function addPart(doc: PDFDocument, part: PacketPart, pictures?: Pictures): Promise<void> {
  if (part.mime !== 'application/pdf') {
    const img = pictures ? await pictures.image(part.bytes, part.mime) : part;
    await addPicture(doc, new Uint8Array(img.bytes), img.mime, 36);
    return;
  }
  try {
    const src = await PDFDocument.load(new Uint8Array(part.bytes), { updateMetadata: false });
    let from = src;
    // Copied pages lose their form, so what was typed in its boxes is drawn on the page first.
    if (src.getForm().getFields().length) {
      try { src.getForm().flatten(); dropDead(src); } catch { from = await PDFDocument.load(new Uint8Array(part.bytes), { updateMetadata: false }); }
    }
    for (const p of await doc.copyPages(from, from.getPageIndices())) doc.addPage(p);
  } catch (e) {
    if (!pictures) throw e;
    for (const p of await pictures.pdf(part.bytes)) await addPicture(doc, p, 'image/jpeg', 0);
  }
}

/** One PDF: the cover sheet, then every part in order. The cover says on which page each one starts. */
export async function buildPacket(cover: Cover | null, parts: PacketPart[], pictures?: Pictures): Promise<Packet> {
  const doc = await PDFDocument.create();
  doc.setTitle(safe(cover?.title ?? 'Enrollment packet'));
  const skipped: string[] = [];
  const listed: Array<{ title: string; from: number; count: number }> = [];
  for (const part of parts) {
    const from = doc.getPageCount();
    try {
      await addPart(doc, part, pictures);
      listed.push({ title: part.title, from, count: doc.getPageCount() - from });
    } catch {
      while (doc.getPageCount() > from) doc.removePage(doc.getPageCount() - 1);
      skipped.push(part.title);
    }
  }
  if (cover) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const facts = cover.facts.filter(([, v]) => v.trim()).map(([k, v]) => ({ k, lines: wrap(v, font, 11, W - 2 * M - 150) }));
    const note = cover.note.trim() ? cover.note.trim().split('\n').flatMap((l) => wrap(l, font, 11, W - 2 * M)) : [];
    const room = H - 2 * M;
    // How many cover pages there will be has to be known first: it moves every page number.
    const rows: Array<{ h: number; draw: (page: ReturnType<PDFDocument['addPage']>, y: number) => void }> = [];
    rows.push({ h: 34, draw: (p, y) => p.drawText(wrap(cover.title, bold, 20, W - 2 * M)[0], { x: M, y: y - 20, size: 20, font: bold, color: BRAND }) });
    rows.push({ h: 26, draw: (p, y) => p.drawText(fmtDate(cover.date), { x: M, y: y - 11, size: 11, font, color: GREY }) });
    for (const f of facts) rows.push({ h: f.lines.length * 15 + 3, draw: (p, y) => {
      p.drawText(safe(f.k), { x: M, y: y - 11, size: 11, font, color: GREY });
      f.lines.forEach((l, i) => p.drawText(l, { x: M + 150, y: y - 11 - i * 15, size: 11, font, color: INK }));
    } });
    if (note.length) rows.push({ h: 14, draw: () => {} });
    for (const l of note) rows.push({ h: 15, draw: (p, y) => p.drawText(l, { x: M, y: y - 11, size: 11, font, color: INK }) });
    let covers = 1;
    const list = () => [
      { h: 42, draw: (p: ReturnType<PDFDocument['addPage']>, y: number) => {
        p.drawText('In this packet', { x: M, y: y - 30, size: 13, font: bold, color: INK });
        p.drawText('Page', { x: W - M - font.widthOfTextAtSize('Page', 9), y: y - 30, size: 9, font, color: GREY });
      } },
      ...listed.map((x) => {
        const lines = wrap(x.title, font, 11, W - 2 * M - 80);
        const at = x.from + 1 + covers;
        const n = x.count > 1 ? `${at}-${at + x.count - 1}` : `${at}`;
        return { h: lines.length * 14 + 8, draw: (p: ReturnType<PDFDocument['addPage']>, y: number) => {
          lines.forEach((l, i) => p.drawText(l, { x: M, y: y - 13 - i * 14, size: 11, font, color: INK }));
          p.drawText(n, { x: W - M - font.widthOfTextAtSize(n, 11), y: y - 13, size: 11, font, color: INK });
          p.drawLine({ start: { x: M, y: y - lines.length * 14 - 6 }, end: { x: W - M, y: y - lines.length * 14 - 6 }, thickness: 0.5, color: LINE });
        } };
      }),
    ];
    const all = () => [...rows, ...(listed.length ? list() : [])];
    let y = room;
    for (const r of all()) { if (y - r.h < 0) { covers++; y = room; } y -= r.h; }
    let at = 0;
    let page = doc.insertPage(at, [W, H]);
    y = H - M;
    for (const r of all()) {
      if (y - r.h < M) { page = doc.insertPage(++at, [W, H]); y = H - M; }
      r.draw(page, y);
      y -= r.h;
    }
  }
  return { bytes: await doc.save(), pages: doc.getPageCount(), skipped };
}
