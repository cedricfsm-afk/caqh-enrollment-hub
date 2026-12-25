// Test helper: pdf.js in Node (legacy build, in-process fake worker).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  '../../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url,
).href;

export { pdfjs };
export const fixture = (name: string): ArrayBuffer => {
  const b = readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

export async function textItemCount(buf: ArrayBuffer): Promise<number> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  let n = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    n += c.items.filter((it) => 'str' in it && it.str.trim()).length;
  }
  return n;
}
