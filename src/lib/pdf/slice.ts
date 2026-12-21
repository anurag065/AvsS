import { PDFDocument } from "pdf-lib";

// Returns a new PDF holding pages from..to (1-based, inclusive) of the source.
export async function slicePdf(data: Uint8Array, from: number, to: number): Promise<Uint8Array> {
  const src = await PDFDocument.load(data, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const first = Math.max(1, from);
  const last = Math.min(src.getPageCount(), to);
  const indices = [];
  for (let p = first; p <= last; p++) indices.push(p - 1);
  const pages = await out.copyPages(src, indices);
  for (const page of pages) out.addPage(page);
  return out.save({ useObjectStreams: true });
}
