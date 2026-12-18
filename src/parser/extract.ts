export interface TextLine { page: number; y: number; text: string }

/** The slice of the pdf.js API we use; lets tests pass the Node build. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array }): { promise: Promise<{
    numPages: number;
    getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
  }> };
}

async function browserPdfjs(): Promise<PdfjsLike> {
  const lib = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib as unknown as PdfjsLike;
}

/** Text items grouped into lines by page and baseline, top to bottom. */
export async function extractLines(pdf: ArrayBuffer, lib?: PdfjsLike): Promise<TextLine[]> {
  const pdfjs = lib ?? (await browserPdfjs());
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf.slice(0)) }).promise;
  const lines: TextLine[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    const byY = new Map<number, Array<{ x: number; s: string }>>();
    for (const it of items as Array<{ str?: string; transform?: number[] }>) {
      if (!it.str?.trim() || !it.transform) continue;
      const y = Math.round(it.transform[5]);
      const key = [...byY.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      byY.set(key, [...(byY.get(key) ?? []), { x: it.transform[4], s: it.str }]);
    }
    [...byY.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([y, parts]) => lines.push({
        page: p, y, text: parts.sort((a, b) => a.x - b.x).map((x) => x.s).join(' ').replace(/\s+/g, ' ').trim(),
      }));
  }
  return lines;
}
