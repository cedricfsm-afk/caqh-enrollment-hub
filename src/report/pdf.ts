import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { REPORT_COLUMNS, type Report } from './status';

const W = 792, H = 612, M = 36; // letter, landscape
const WIDTHS = [118, 130, 74, 92, 62, 76, 82, 86]; // adds up to the page less its margins
const INK = rgb(0.1, 0.13, 0.17), GREY = rgb(0.38, 0.42, 0.48), LINE = rgb(0.82, 0.85, 0.88), BRAND = rgb(0.09, 0.29, 0.45), BAND = rgb(0.95, 0.96, 0.98);

/** The built-in PDF fonts hold Western European letters only. */
const safe = (s: string) => [...s.replace(/\s+/g, ' ')].map((c) => (/[\x20-\x7e\xa0-\xff–—‘’“”•…]/.test(c) ? c : c.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?')).join('');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (let word of safe(text).split(' ')) {
    while (font.widthOfTextAtSize(word, size) > width) { // one long word: cut it
      let n = word.length;
      while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
      if (line) { out.push(line); line = ''; }
      out.push(word.slice(0, n)); word = word.slice(n);
    }
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width) { out.push(line); line = word; } else line = next;
  }
  if (line || !out.length) out.push(line);
  return out;
}

/** Clean letter-size PDF, ready to email. */
export async function reportPdf(r: Report): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Enrollment status: ${safe(r.title)}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const fresh = () => { page = doc.addPage([W, H]); y = H - M; };
  const room = (h: number) => { if (y - h < M + 16) { fresh(); return true; } return false; };
  const text = (s: string, x: number, size: number, f = font, color = INK) => page.drawText(safe(s), { x, y: y - size, size, font: f, color });
  const para = (s: string, size: number, f = font, color = INK, indent = 0) => {
    for (const l of wrap(s, f, size, W - 2 * M - indent)) { room(size + 4); text(l, M + indent, size, f, color); y -= size + 4; }
  };
  para('Enrollment status', 10, bold, BRAND);
  para(r.title, 18, bold);
  para(`As of ${r.date}`, 10, font, GREY);
  y -= 4;
  para(r.counts.filter((c) => c.n).map((c) => `${c.label}: ${c.n}`).join('   |   ') || 'No enrollments yet', 10, bold);
  y -= 8;

  const head = () => {
    page.drawRectangle({ x: M, y: y - 17, width: W - 2 * M, height: 17, color: BRAND });
    let x = M;
    REPORT_COLUMNS.forEach((c, i) => { page.drawText(c, { x: x + 4, y: y - 12, size: 8, font: bold, color: rgb(1, 1, 1) }); x += WIDTHS[i]; });
    y -= 17;
  };
  const needs = (title: string, list: string[]) => {
    if (!list.length) return;
    y -= 6;
    room(30);
    para(title, 9, bold);
    for (const n of list) para(`•  ${n}`, 9, font, INK, 6);
  };
  for (const s of r.sections) {
    room(76);
    para(s.name, 12, bold);
    para([s.npi && `NPI ${s.npi}`, s.specialty].filter(Boolean).join('  |  '), 9, font, GREY);
    y -= 2;
    if (s.rows.length) {
      head();
      s.rows.forEach((row, n) => {
        const cells = row.map((c, i) => wrap(c, i === 3 ? bold : font, 8, WIDTHS[i] - 8).slice(0, 12));
        const h = Math.max(...cells.map((c) => c.length)) * 10 + 7;
        if (room(h)) { para(`${s.name} (continued)`, 9, font, GREY); head(); }
        if (n % 2) page.drawRectangle({ x: M, y: y - h, width: W - 2 * M, height: h, color: BAND });
        let x = M;
        cells.forEach((lines, i) => {
          lines.forEach((l, k) => page.drawText(l, { x: x + 4, y: y - 11 - k * 10, size: 8, font: i === 3 ? bold : font, color: INK }));
          x += WIDTHS[i];
        });
        y -= h;
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
      });
    } else para('No enrollments yet.', 9, font, GREY);
    needs('What we need from you', s.needs);
    y -= 14;
  }
  needs('What we need for the group', r.groupNeeds);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const t = `Page ${i + 1} of ${pages.length}`;
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: M - 14, size: 8, font, color: GREY });
    p.drawText(r.sections.some((s) => s.rows.some((x) => x[6].includes('(est.)'))) ? '(est.) = estimated from the payer\'s usual renewal cycle' : '', { x: M, y: M - 14, size: 8, font, color: GREY });
  });
  return doc.save();
}
