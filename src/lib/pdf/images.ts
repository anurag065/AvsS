// Embedded raster images with their position on the page, re-encoded as PNG.
// Logos and watermarks are dropped because they repeat on many pages.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PNG } from "pngjs";
import { openPdf } from "./text";

export type PdfImage = {
  page: number;
  bbox: [number, number, number, number]; // x0, y0, x1, y1 in PDF points, top-left origin
  width: number;
  height: number;
  png: Buffer;
};

type Matrix = [number, number, number, number, number, number];
type RawImage = { width: number; height: number; kind: number; data?: Uint8ClampedArray | Uint8Array };

function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

function getObject(page: pdfjs.PDFPageProxy, id: string, timeoutMs = 3000): Promise<RawImage | null> {
  const store = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      store.get(id, (obj: unknown) => {
        clearTimeout(timer);
        resolve((obj as RawImage) ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

function toPng(img: RawImage): Buffer | null {
  if (!img.data) return null;
  const { width, height, kind, data } = img;
  const png = new PNG({ width, height });
  const out = png.data;
  const n = width * height;
  if (kind === 3) {
    // RGBA
    out.set(data.subarray(0, n * 4));
  } else if (kind === 2) {
    // RGB
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      out[i * 4] = data[j];
      out[i * 4 + 1] = data[j + 1];
      out[i * 4 + 2] = data[j + 2];
      out[i * 4 + 3] = 255;
    }
  } else if (kind === 1) {
    // 1 bit per pixel grayscale, rows padded to bytes
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const o = (y * width + x) * 4;
        out[o] = v;
        out[o + 1] = v;
        out[o + 2] = v;
        out[o + 3] = 255;
      }
    }
  } else {
    return null;
  }
  return PNG.sync.write(png);
}

export async function extractImages(
  data: Uint8Array,
  opts: { minPoints?: number; repeatLimit?: number } = {},
): Promise<PdfImage[]> {
  const minPoints = opts.minPoints ?? 40; // ignore tiny decorations
  const repeatLimit = opts.repeatLimit ?? 3; // same image on >= 3 pages = logo or watermark
  const doc = await openPdf(data);
  try {
    const found: (PdfImage & { key: string })[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const { height } = page.getViewport({ scale: 1 });
      const ops = await page.getOperatorList();
      let ctm: Matrix = [1, 0, 0, 1, 0, 0];
      const stack: Matrix[] = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i];
        if (fn === pdfjs.OPS.save) stack.push(ctm);
        else if (fn === pdfjs.OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === pdfjs.OPS.transform) ctm = mul(args as Matrix, ctm);
        else if (fn === pdfjs.OPS.paintImageXObject) {
          const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
          const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
          const bbox: [number, number, number, number] = [
            Math.round(Math.min(...xs)),
            Math.round(height - Math.max(...ys)),
            Math.round(Math.max(...xs)),
            Math.round(height - Math.min(...ys)),
          ];
          if (bbox[2] - bbox[0] < minPoints || bbox[3] - bbox[1] < minPoints) continue;
          const img = await getObject(page, args[0] as string);
          if (!img || !img.data) continue;
          const png = toPng(img);
          if (!png) continue;
          found.push({ page: p, bbox, width: img.width, height: img.height, png, key: `${img.width}x${img.height}@${bbox.join(",")}` });
        }
      }
      page.cleanup();
    }
    const pagesPerKey = new Map<string, Set<number>>();
    for (const f of found) {
      if (!pagesPerKey.has(f.key)) pagesPerKey.set(f.key, new Set());
      pagesPerKey.get(f.key)!.add(f.page);
    }
    return found
      .filter((f) => (pagesPerKey.get(f.key)?.size ?? 0) < repeatLimit)
      .map((f) => ({ page: f.page, bbox: f.bbox, width: f.width, height: f.height, png: f.png }));
  } finally {
    await doc.cleanup();
  }
}
