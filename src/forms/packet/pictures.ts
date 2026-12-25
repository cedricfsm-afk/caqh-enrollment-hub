import { openPdf } from '../../files/extract';
import type { Pictures } from './build';

const LONG_SIDE = 2200; // about 200 dots an inch on letter paper

const jpeg = (canvas: HTMLCanvasElement): Promise<Uint8Array> => new Promise((ok, no) => {
  canvas.toBlob((b) => (b ? void b.arrayBuffer().then((x) => ok(new Uint8Array(x))) : no(new Error('No picture'))), 'image/jpeg', 0.85);
});

/** White under a see-through picture, which JPEG would turn black. */
function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

export const pictures: Pictures = {
  // Many insurers lock their certificates against changes. They open without a password but can't be copied page by page.
  pdf: async (bytes) => {
    const doc = await openPdf(bytes);
    const out: Uint8Array[] = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(base.width, base.height) });
        const { canvas } = sheet(viewport.width, viewport.height);
        await page.render({ canvas, viewport }).promise;
        out.push(await jpeg(canvas));
      }
    } finally {
      void doc.loadingTask.destroy();
    }
    return out;
  },
  // Phones store photos sideways with a note on how to turn them, which PDFs ignore. They are also far larger than paper needs.
  image: async (bytes, mime) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }), { imageOrientation: 'from-image' });
    const k = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const { canvas, ctx } = sheet(bitmap.width * k, bitmap.height * k);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return { bytes: await jpeg(canvas), mime: 'image/jpeg' };
  },
};
