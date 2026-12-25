import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { safe, wrap } from './pdf-text';

/** The parts a message, letter or note is made of. */
export type Block = { kind: 'p'; text: string } | { kind: 'h'; text: string } | { kind: 'list'; items: string[] } | { kind: 'table'; head: string[]; rows: string[][] };

const W = 612, H = 792;
const INK = rgb(0.1, 0.13, 0.17), GREY = rgb(0.38, 0.42, 0.48), LINE = rgb(0.82, 0.85, 0.88);

/** Letter-size pages from plain blocks. `widths` are shares of the page for table columns. */
export async function blockPdf(title: string, blocks: Block[], o: { margin?: number; size?: number; widths?: number[]; pageNumbers?: boolean } = {}): Promise<Uint8Array> {
  const M = o.margin ?? 54, size = o.size ?? 11, lead = Math.round(size * 1.4);
  const doc = await PDFDocument.create();
  doc.setTitle(safe(title));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([W, H]);
  let y = H - M;
  const room = (h: number) => { if (y - h >= M) return false; page = doc.addPage([W, H]); y = H - M; return true; };
  const lines = (text: string, f: PDFFont, indent = 0) => {
    for (const raw of text.split('\n')) for (const l of wrap(raw, f, size, W - 2 * M - indent)) { room(lead); page.drawText(l, { x: M + indent, y: y - size, size, font: f, color: INK }); y -= lead; }
  };
  for (const b of blocks) {
    if (b.kind === 'p') { lines(b.text, font); y -= lead / 2; }
    else if (b.kind === 'h') { room(lead * 3); lines(b.text, bold); y -= 3; }
    else if (b.kind === 'list') { for (const i of b.items) lines(`•  ${i}`, font, 6); y -= lead / 2; }
    else {
      const s = Math.min(size, 9), step = Math.round(s * 1.35);
      const shares = o.widths ?? b.head.map(() => 1);
      const all = shares.reduce((n, x) => n + x, 0);
      const widths = shares.map((x) => (x / all) * (W - 2 * M));
      const row = (cells: string[], f: PDFFont) => {
        const cut = cells.map((c, i) => wrap(c, f, s, widths[i] - 8));
        const h = Math.max(...cut.map((c) => c.length)) * step + 7;
        if (room(h) && f !== bold) row(b.head, bold);
        let x = M;
        cut.forEach((ls, i) => { ls.forEach((l, k) => page.drawText(l, { x: x + 2, y: y - s - 3 - k * step, size: s, font: f, color: INK })); x += widths[i]; });
        y -= h;
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
      };
      row(b.head, bold);
      for (const r of b.rows) row(r, font);
      y -= lead / 2;
    }
  }
  if (o.pageNumbers) doc.getPages().forEach((p, i, l) => {
    const t = `Page ${i + 1} of ${l.length}`;
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: M - 18, size: 8, font, color: GREY });
  });
  return doc.save();
}
