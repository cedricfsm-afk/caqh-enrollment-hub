/** One pdf.js text run. `font` lets the ProView layout tell labels from values. */
export interface TextCell { x: number; w: number; font: string; text: string }
export interface TextLine { page: number; y: number; text: string; cells?: TextCell[] }

/** The slice of the pdf.js API we use; lets tests pass the Node build. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array }): { promise: Promise<{
    numPages: number;
    getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
  }> };
}

export async function loadPdfjs() {
  const lib = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
}
const browserPdfjs = async () => (await loadPdfjs()) as unknown as PdfjsLike;

/** Opens a PDF to draw its pages. The bytes are copied: pdf.js takes over what it is given. */
export const openPdf = async (bytes: Uint8Array) => (await loadPdfjs()).getDocument({ data: new Uint8Array(bytes) }).promise;

/** Text items grouped into lines by page and baseline, top to bottom. */
export async function extractLines(pdf: ArrayBuffer, lib?: PdfjsLike): Promise<TextLine[]> {
  const pdfjs = lib ?? (await browserPdfjs());
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf.slice(0)) }).promise;
  const lines: TextLine[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    const byY = new Map<number, TextCell[]>();
    for (const it of items as Array<{ str?: string; transform?: number[]; width?: number; fontName?: string }>) {
      if (!it.str?.trim() || !it.transform) continue;
      const y = Math.round(it.transform[5]);
      const key = [...byY.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      const cell = { x: it.transform[4], w: it.width ?? 0, font: it.fontName ?? '', text: it.str.trim() };
      byY.set(key, [...(byY.get(key) ?? []), cell]);
    }
    [...byY.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([y, cells]) => {
        cells.sort((a, b) => a.x - b.x);
        lines.push({ page: p, y, text: cells.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim(), cells });
      });
  }
  return lines;
}
