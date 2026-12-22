// Text layer extraction with pdfjs (pure JS, no native deps). Coordinates use a top-left origin.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

// x,y: baseline start of the run; w,h: advance width and font height, all in PDF points.
export type TextItem = { str: string; x: number; y: number; w: number; h: number; hasEOL: boolean };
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
        items.push({
          str: it.str,
          x: it.transform[4],
          y: height - it.transform[5],
          w: it.width,
          h: it.height || Math.abs(it.transform[3]) || 10,
          hasEOL: it.hasEOL,
        });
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

// Page text with the running page header and footer removed, joined across pages.
// Coaching PDFs print the same institute header and a "Page N of M" line on every page; when an
// explanation runs across a page break those lines land between two of its sentences, so matching
// the transcription against `fullText` fails even though the transcription is exact. A line is
// treated as boilerplate when it sits at the top or bottom of a page and the same line opens or
// closes at least half of the pages (or it is a "Page N of M" line).
export function bodyText(pdf: PdfText, edge = 8): string {
  const pages = pdf.pages.map((pg) => pg.text.split("\n").map((l) => l.trim()));
  if (pages.length < 3) return pdf.fullText;
  const top = new Map<string, number>();
  const bottom = new Map<string, number>();
  for (const lines of pages) {
    for (const l of new Set(lines.slice(0, edge))) if (l) top.set(l, (top.get(l) ?? 0) + 1);
    for (const l of new Set(lines.slice(-edge))) if (l) bottom.set(l, (bottom.get(l) ?? 0) + 1);
  }
  const need = Math.ceil(pages.length / 2);
  const pageNo = /^page\s+\d+\s+of\s+\d+$/i;
  const isTop = (l: string) => !l || pageNo.test(l) || (top.get(l) ?? 0) >= need;
  const isBottom = (l: string) => !l || pageNo.test(l) || (bottom.get(l) ?? 0) >= need;
  return pages
    .map((lines) => {
      let a = 0;
      let b = lines.length;
      while (a < b && a < edge && isTop(lines[a])) a++;
      while (b > a && lines.length - b < edge && isBottom(lines[b - 1])) b--;
      return lines.slice(a, b).join("\n");
    })
    .join("\n");
}
