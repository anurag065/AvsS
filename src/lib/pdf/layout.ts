// Code-only reading of a coaching paper from the PDF text layer, using coordinates.
// Nothing here writes text: every string is copied from the PDF's own text items.
import type { PdfPage, PdfText, TextItem } from "./text";

// A region of a page in PDF points, top-left origin.
export type Rect = { page: number; x0: number; y0: number; x1: number; y1: number };

export type Line = {
  page: number;
  col: number;
  y: number; // baseline
  top: number;
  bottom: number;
  x0: number;
  x1: number;
  text: string;
  items: TextItem[];
};

export type PageBands = { headerBottom: number; footerTop: number };

const MARKER_RE = /^Q\.?\s*(\d{1,3})\s*[).:]\s*/;
const OPTION_RE = /^\(?([a-d])[).]\s*/;
const CONFIDENCE_RE = /100\s*%.*0\s*%/;
const PAGE_NO_RE = /^(page\s+\d+\s+of\s+\d+|\[\s*\d+\s*\]|\d{1,3})$/i;

function squash(s: string) {
  return s.replace(/\s+/g, " ").trim();
}

// ---- lines --------------------------------------------------------------------------------

// Groups a page's items into lines: items in the same column whose baselines sit within 2pt.
function linesOf(page: PdfPage, colOf: (it: TextItem) => number): Line[] {
  const items = page.items.filter((it) => it.str.trim().length > 0).map((it) => ({ it, col: colOf(it) }));
  items.sort((a, b) => a.col - b.col || a.it.y - b.it.y || a.it.x - b.it.x);
  const lines: Line[] = [];
  let cur: (Line & { raw: { it: TextItem }[] }) | null = null;
  for (const { it, col } of items) {
    if (!cur || cur.col !== col || Math.abs(it.y - cur.y) > 2) {
      if (cur) lines.push(finish(cur));
      cur = { page: page.number, col, y: it.y, top: it.y - it.h, bottom: it.y + it.h * 0.28, x0: it.x, x1: it.x + it.w, text: "", items: [], raw: [{ it }] };
    } else {
      cur.raw.push({ it });
      cur.top = Math.min(cur.top, it.y - it.h);
      cur.bottom = Math.max(cur.bottom, it.y + it.h * 0.28);
      cur.x0 = Math.min(cur.x0, it.x);
      cur.x1 = Math.max(cur.x1, it.x + it.w);
    }
  }
  if (cur) lines.push(finish(cur));
  return lines;

  function finish(l: Line & { raw: { it: TextItem }[] }): Line {
    const its = l.raw.map((r) => r.it).sort((a, b) => a.x - b.x);
    let text = "";
    let prevEnd = -Infinity;
    for (const it of its) {
      const s = squash(it.str);
      if (!s) continue;
      if (text) {
        const gap = it.x - prevEnd;
        // a wide gap between runs on one line is a table cell or column boundary: keep two spaces
        text += gap > 12 ? "  " : text.endsWith(" ") || s.startsWith(" ") ? "" : " ";
      }
      text += s;
      prevEnd = it.x + it.w;
    }
    return { page: l.page, col: l.col, y: l.y, top: l.top, bottom: l.bottom, x0: l.x0, x1: l.x1, text: squash(text), items: its };
  }
}

// ---- header / footer bands ------------------------------------------------------------------

// Lines that open or close at least half of the pages (institute header, address footer) and
// page-number lines are the running furniture. Returns, per page, the y below the header and
// the y above the footer.
export function pageBands(pdf: PdfText, allLines: Map<number, Line[]>, edge = 8): Map<number, PageBands> {
  const bands = new Map<number, PageBands>();
  const pages = pdf.pages;
  const need = Math.max(2, Math.ceil(pages.length / 2));
  const top = new Map<string, number>();
  const bottom = new Map<string, number>();
  const key = (l: Line) => l.text.replace(/\d+/g, "#");
  for (const pg of pages) {
    const ls = (allLines.get(pg.number) ?? []).slice().sort((a, b) => a.y - b.y);
    for (const k of new Set(ls.slice(0, edge).map(key))) top.set(k, (top.get(k) ?? 0) + 1);
    for (const k of new Set(ls.slice(-edge).map(key))) bottom.set(k, (bottom.get(k) ?? 0) + 1);
  }
  // Question content is never furniture, however often it opens or closes a page: a confidence
  // row ends most pages, and a question's options can start one. Treating those as a footer or
  // header cuts the other column's lines above or below them.
  const isContent = (l: Line) => CONFIDENCE_RE.test(l.text) || OPTION_RE.test(l.text) || MARKER_RE.test(l.text);
  const isFurniture = (l: Line, m: Map<string, number>) =>
    !isContent(l) && ((pages.length >= 3 && (m.get(key(l)) ?? 0) >= need) || PAGE_NO_RE.test(l.text));
  for (const pg of pages) {
    const ls = (allLines.get(pg.number) ?? []).slice().sort((a, b) => a.y - b.y);
    let headerBottom = 0;
    let footerTop = pg.height;
    for (let i = 0; i < Math.min(edge, ls.length); i++) {
      if (!isFurniture(ls[i], top)) break;
      headerBottom = Math.max(headerBottom, ls[i].bottom + 1);
    }
    for (let i = ls.length - 1; i >= Math.max(0, ls.length - edge); i--) {
      if (!isFurniture(ls[i], bottom)) break;
      footerTop = Math.min(footerTop, ls[i].top - 1);
    }
    bands.set(pg.number, { headerBottom, footerTop });
  }
  return bands;
}

// ---- document model -------------------------------------------------------------------------

export type Doc = {
  pdf: PdfText;
  columns: number;
  colBounds: { x0: number; x1: number }[]; // text extents of each column across the document
  bands: Map<number, PageBands>;
  lines: Line[]; // body lines only, in reading order: page, column, y
};

// Column split from the x positions of the question markers: one cluster = one column.
function detectColumns(pdf: PdfText): { columns: number; split: number } {
  const xs: number[] = [];
  for (const pg of pdf.pages) for (const it of pg.items) if (MARKER_RE.test(it.str.trim())) xs.push(it.x);
  if (xs.length < 2) return { columns: 1, split: Infinity };
  xs.sort((a, b) => a - b);
  const width = pdf.pages[0]?.width ?? 600;
  // largest gap between consecutive marker x positions, if it is a real column jump
  let bestGap = 0;
  let at = 0;
  for (let i = 1; i < xs.length; i++) {
    const g = xs[i] - xs[i - 1];
    if (g > bestGap) {
      bestGap = g;
      at = i;
    }
  }
  if (bestGap < width * 0.25) return { columns: 1, split: Infinity };
  // The right column never has a run starting left of its own markers, while left-column runs
  // can start anywhere up to the gutter: split just left of the right column's marker x.
  return { columns: 2, split: xs[at] - 4 };
}

export function buildDoc(pdf: PdfText): Doc {
  const { columns, split } = detectColumns(pdf);
  const colOf = (it: TextItem) => (columns === 2 && it.x + Math.min(it.w, 4) >= split ? 1 : 0);
  const perPage = new Map<number, Line[]>();
  for (const pg of pdf.pages) perPage.set(pg.number, linesOf(pg, colOf));
  const bands = pageBands(pdf, perPage);
  const lines: Line[] = [];
  for (const pg of pdf.pages) {
    const b = bands.get(pg.number)!;
    for (const l of perPage.get(pg.number)!) {
      if (l.y <= b.headerBottom || l.y >= b.footerTop + 1) continue;
      lines.push(l);
    }
  }
  lines.sort((a, b) => a.page - b.page || a.col - b.col || a.y - b.y);
  // Column extents from the body lines; full-width lines (front matter) must not widen a column
  // past the gutter, so each column is capped at the split.
  const colBounds: { x0: number; x1: number }[] = [];
  for (let c = 0; c < columns; c++) {
    const ls = lines.filter((l) => l.col === c);
    let x0 = Math.min(...ls.map((l) => l.x0));
    let x1 = Math.max(...ls.map((l) => l.x1));
    if (columns === 2 && c === 0) x1 = Math.min(x1, split - 6);
    if (columns === 2 && c === 1) x0 = Math.max(x0, split);
    colBounds.push({ x0, x1 });
  }
  return { pdf, columns, colBounds, bands, lines };
}

// Does the PDF carry a usable text layer? Scanned papers have none or only noise.
export function hasTextLayer(pdf: PdfText): boolean {
  const chars = pdf.fullText.replace(/\s+/g, "").length;
  return chars >= 200 * Math.max(1, pdf.numPages) * 0.2;
}

// "This Test Booklet contains 50 items" or "50 questions" in the front matter.
export function declaredTotal(fullText: string): number | null {
  const m = fullText.match(/contains\s+(\d{1,3})\s+(?:items|questions)/i) ?? fullText.match(/\b(\d{2,3})\s+questions\b/i);
  return m ? Number(m[1]) : null;
}

// Pads a group of consecutive lines on one page into a crop rectangle, clamped to the body band.
function rectFor(doc: Doc, ls: Line[], col: number, pad = 4): Rect {
  const page = ls[0].page;
  const pg = doc.pdf.pages[page - 1];
  const b = doc.bands.get(page)!;
  const cb = doc.colBounds[col] ?? doc.colBounds[0];
  return {
    page,
    x0: Math.max(0, cb.x0 - pad - 4),
    x1: Math.min(pg.width, cb.x1 + pad + 4),
    // a tight top keeps the previous line's descenders out; the bottom gets the full pad
    y0: Math.max(b.headerBottom, Math.min(...ls.map((l) => l.top)) - 1),
    y1: Math.min(b.footerTop, Math.max(...ls.map((l) => l.bottom)) + pad),
  };
}

// Splits lines by page and column, one rect per run.
function rectsFor(doc: Doc, ls: Line[]): Rect[] {
  const out: Rect[] = [];
  let run: Line[] = [];
  for (const l of ls) {
    if (run.length && (run[0].page !== l.page || run[0].col !== l.col)) {
      out.push(rectFor(doc, run, run[0].col));
      run = [];
    }
    run.push(l);
  }
  if (run.length) out.push(rectFor(doc, run, run[0].col));
  return out;
}

// Joins printed lines back into text. A line is a paragraph end when it stops short of the
// column, ends a sentence, or the next line starts a numbered statement.
function joinLines(ls: Line[], colX1: number, colWidth: number): string {
  let out = "";
  for (let i = 0; i < ls.length; i++) {
    const cur = ls[i].text;
    if (i === 0) {
      out = cur;
      continue;
    }
    const prev = ls[i - 1];
    const prevShort = prev.x1 < colX1 - colWidth * 0.12;
    const prevEnds = /[.?:;]["”’)]?$/.test(prev.text);
    const curList = /^(\d{1,2}\.\s|\(?[ivx]+\)\s|\([a-d]\)\s|Statement\s*[-\d]|Assertion|Reason\b|Column|List[- ]|Codes?\s*:|Select |Which |How many|Consider |With reference)/i.test(cur);
    out += prevShort || prevEnds || curList ? "\n" : " ";
    out += cur;
  }
  return out;
}

// ---- question paper --------------------------------------------------------------------------

export type QuestionEntry = {
  number: number;
  page: number;
  body: string;
  options: { a: string | null; b: string | null; c: string | null; d: string | null };
  crops: Rect[];
};

export function questionLayout(doc: Doc): QuestionEntry[] {
  const { lines } = doc;
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i++) if (MARKER_RE.test(lines[i].text)) starts.push(i);
  const seen = new Set<number>();
  const entries: QuestionEntry[] = [];
  for (let s = 0; s < starts.length; s++) {
    const i = starts[s];
    const m = lines[i].text.match(MARKER_RE)!;
    const number = Number(m[1]);
    if (seen.has(number)) continue;
    seen.add(number);
    const hardEnd = s + 1 < starts.length ? starts[s + 1] : lines.length;
    // the question runs to its confidence line, else to the next marker
    let end = hardEnd;
    for (let j = i + 1; j < hardEnd; j++) {
      if (CONFIDENCE_RE.test(lines[j].text)) {
        end = j;
        break;
      }
    }
    const qlines = lines.slice(i, end).map((l, k) => (k === 0 ? { ...l, text: l.text.replace(MARKER_RE, "") } : l)).filter((l) => l.text.length > 0 || l.items.length > 0);
    const col = lines[i].col;
    const cb = doc.colBounds[col] ?? doc.colBounds[0];
    const colWidth = cb.x1 - cb.x0;

    const bodyLines: Line[] = [];
    const opts: { key: "a" | "b" | "c" | "d"; lines: Line[] }[] = [];
    for (const l of qlines) {
      const om = l.text.match(OPTION_RE);
      // options must arrive in order a, b, c, d; anything else is a line inside the current block
      if (om && (opts.length === 0 ? om[1] === "a" : "abcd".indexOf(om[1]) === opts.length)) {
        opts.push({ key: om[1] as "a" | "b" | "c" | "d", lines: [{ ...l, text: l.text.replace(OPTION_RE, "") }] });
      } else if (opts.length) {
        opts[opts.length - 1].lines.push(l);
      } else {
        bodyLines.push(l);
      }
    }
    const options = { a: null as string | null, b: null as string | null, c: null as string | null, d: null as string | null };
    for (const o of opts) options[o.key] = joinLines(o.lines, cb.x1, colWidth).trim() || null;
    const body = joinLines(bodyLines, cb.x1, colWidth).trim();
    const cropLines = lines.slice(i, end);
    entries.push({ number, page: lines[i].page, body, options, crops: rectsFor(doc, cropLines) });
  }
  return entries.sort((a, b) => a.number - b.number);
}

// ---- solutions ---------------------------------------------------------------------------------

export type SolutionEntry = {
  number: number;
  page: number; // page of the "Q.n)" marker
  ansPage: number | null; // page of the "Ans)" line
  answer: string | null;
  source: string | null;
  sources: string | null;
  subject: string | null;
  topic: string | null;
  crops: Rect[]; // from the "Ans)" line to just above the next "Q.n)"
};

const ANS_RE = /^Ans(?:wer)?\s*[).:\-]*\s*\(?([a-dA-D])\)?(?![A-Za-z])/;
const SOURCE_RE = /^Source\s*s?\s*[:)]*\s*/i;
const SUBJECT_RE = /^Subject\s*[:)]*\s*/i;
const TOPIC_RE = /^Topic\s*[:)]*\s*/i;
const SUBTOPIC_RE = /^Sub\s*-?\s*topic\s*[:)]*\s*/i;

export function solutionLayout(doc: Doc): SolutionEntry[] {
  const { lines } = doc;
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i++) if (MARKER_RE.test(lines[i].text)) starts.push(i);
  const seen = new Set<number>();
  const entries: SolutionEntry[] = [];
  for (let s = 0; s < starts.length; s++) {
    const i = starts[s];
    const number = Number(lines[i].text.match(MARKER_RE)![1]);
    if (seen.has(number)) continue;
    seen.add(number);
    const end = s + 1 < starts.length ? starts[s + 1] : lines.length;
    const span = lines.slice(i, end);

    let ansAt = -1;
    let answer: string | null = null;
    for (let j = 0; j < span.length; j++) {
      const m = span[j].text.match(ANS_RE);
      if (m) {
        ansAt = j;
        answer = m[1].toLowerCase();
        break;
      }
    }
    let source: string | null = null;
    const sourceLines: string[] = [];
    let subject: string | null = null;
    let topic: string | null = null;
    let inSource = false;
    for (const l of span) {
      if (SUBJECT_RE.test(l.text)) {
        inSource = false;
        subject = l.text.replace(SUBJECT_RE, "").trim() || subject;
      } else if (TOPIC_RE.test(l.text)) {
        inSource = false;
        topic = l.text.replace(TOPIC_RE, "").trim() || topic;
      } else if (SUBTOPIC_RE.test(l.text)) {
        inSource = false;
      } else if (SOURCE_RE.test(l.text)) {
        inSource = true;
        const v = l.text.replace(SOURCE_RE, "").trim();
        if (source === null) source = v || null;
        sourceLines.push(l.text);
      } else if (inSource) {
        sourceLines.push(l.text);
      }
    }
    // "Source:" printed alone on its line, with the references underneath: take the first of them.
    if (source === null && sourceLines.length > 1) source = sourceLines.slice(1).map((l) => l.trim()).find(Boolean) ?? null;
    const cropLines = ansAt >= 0 ? span.slice(ansAt) : span;
    entries.push({
      number,
      page: lines[i].page,
      ansPage: ansAt >= 0 ? span[ansAt].page : null,
      answer,
      source,
      sources: sourceLines.length ? sourceLines.join("\n") : null,
      subject,
      topic,
      crops: rectsFor(doc, cropLines),
    });
  }
  return entries.sort((a, b) => a.number - b.number);
}
