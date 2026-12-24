import type { PDFFont } from 'pdf-lib';

/** The built-in PDF fonts hold Western European letters only. */
export const safe = (s: string) => [...s.replace(/\s+/g, ' ')].map((c) => (/[\x20-\x7e\xa0-\xff–—‘’“”•…]/.test(c) ? c : c.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?')).join('');

/** Lines of `text` that fit the width. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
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
