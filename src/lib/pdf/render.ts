// Renders PDF pages to pixels with pdfjs + @napi-rs/canvas and cuts out regions as images.
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Rect } from "./layout";
import { openPdf } from "./text";

// 3x = about 216 dpi on an A4 page: sharp when zoomed on a phone, 100-200 KB per solution as WebP.
export const CROP_SCALE = 3;
export const WEBP_QUALITY = 82;

export type CropImage = { bytes: Buffer; width: number; height: number; contentType: string };

export class PageRenderer {
  private doc: PDFDocumentProxy | null = null;
  private cache = new Map<string, Canvas>();

  constructor(private readonly data: Uint8Array) {}

  private async open() {
    if (!this.doc) this.doc = await openPdf(this.data);
    return this.doc;
  }

  // Full page as a canvas at the given scale, cached per page and scale.
  async page(pageNo: number, scale = CROP_SCALE): Promise<Canvas> {
    const key = `${pageNo}@${scale}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const doc = await this.open();
    const page = await doc.getPage(pageNo);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise;
    page.cleanup();
    this.cache.set(key, canvas);
    return canvas;
  }

  // Cuts a rectangle (PDF points) out of the rendered page as WebP.
  async crop(rect: Rect, scale = CROP_SCALE): Promise<CropImage> {
    const src = await this.page(rect.page, scale);
    const x = Math.max(0, Math.floor(rect.x0 * scale));
    const y = Math.max(0, Math.floor(rect.y0 * scale));
    const w = Math.max(1, Math.min(src.width - x, Math.ceil((rect.x1 - rect.x0) * scale)));
    const h = Math.max(1, Math.min(src.height - y, Math.ceil((rect.y1 - rect.y0) * scale)));
    const out = createCanvas(w, h);
    out.getContext("2d").drawImage(src, x, y, w, h, 0, 0, w, h);
    const bytes = await out.encode("webp", WEBP_QUALITY);
    return { bytes, width: w, height: h, contentType: "image/webp" };
  }

  // A whole page as JPEG, for the positions-only Claude fallback.
  async pageJpeg(pageNo: number, scale = 1.5): Promise<{ bytes: Buffer; width: number; height: number }> {
    const c = await this.page(pageNo, scale);
    return { bytes: await c.encode("jpeg", 80), width: c.width, height: c.height };
  }

  release(pageNo?: number) {
    if (pageNo === undefined) this.cache.clear();
    else for (const k of [...this.cache.keys()]) if (k.startsWith(`${pageNo}@`)) this.cache.delete(k);
  }

  async close() {
    this.cache.clear();
    if (this.doc) await this.doc.cleanup();
    this.doc = null;
  }
}
