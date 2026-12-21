// Text layer extraction with pdfjs (pure JS, no native deps). Coordinates use a top-left origin.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

export type TextItem = { str: string; x: number; y: number; hasEOL: boolean };
export type PdfPage = { number: number; width: number; height: number; text: string; items: TextItem[] };
export type PdfText = { numPages: number; pages: PdfPage[]; fullText: string };

export async function openPdf(data: Uint8Array) {
  // pdfjs takes ownership of the buffer, so hand it a copy.
  return pdfjs.getDocument({
    data: new Uint8Array(data),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
}

export async function extractText(data: Uint8Array): Promise<PdfText> {
  const doc = await openPdf(data);
  try {
    const pages: PdfPage[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const { width, height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: TextItem[] = [];
      let text = "";
      for (const it of content.items) {
        if (!("str" in it)) continue;
        items.push({ str: it.str, x: it.transform[4], y: height - it.transform[5], hasEOL: it.hasEOL });
        text += it.str;
        text += it.hasEOL ? "\n" : " ";
      }
      pages.push({ number: p, width, height, text, items });
      page.cleanup();
    }
    return { numPages: doc.numPages, pages, fullText: pages.map((pg) => pg.text).join("\n") };
  } finally {
    await doc.cleanup();
  }
}
