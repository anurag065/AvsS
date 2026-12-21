// Facts read from the text layer by code: test code, title, duration, question markers, answer key.
import type { PdfText } from "./text";

export type Marker = { number: number; page: number; y: number };
export type Batch = { index: number; from: number; to: number; pageFrom: number; pageTo: number };

const CODE_PATTERNS = [/Test\s*Code\s*[:\-]?\s*(\d{4,8})/i, /\bTest\s+(\d{6})\b/, /\bCode\s*[:\-]?\s*(\d{5,8})\b/i];

export function detectTestCode(text: string): string | null {
  const head = text.slice(0, 6000);
  for (const re of CODE_PATTERNS) {
    const m = head.match(re);
    if (m) return m[1];
  }
  return null;
}

// "SFG 2027 | LEVEL 1 |Test 1 | Test 421101 |"  ->  "SFG 2027 · Level 1 · Test 1"
export function detectTitle(text: string, code: string): string | null {
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.includes(code) && l.includes("|"));
  if (!line) return null;
  const parts = line
    .split("|")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s && !s.includes(code) && !/solutions?|test\s*code|answer\s*key/i.test(s))
    .map((s) => {
      const longest = Math.max(...s.split(/\s+/).map((w) => w.replace(/[^A-Za-z]/g, "").length));
      const allCaps = s === s.toUpperCase() && /[A-Z]/.test(s);
      return allCaps && longest > 3 ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s;
    });
  return parts.length ? parts.join(" · ") : null;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

// "Time Allowed: ONE HOUR" -> 60; "90 MINUTES" -> 90; "2 HOURS 30 MINUTES" -> 150
export function detectMinutes(text: string): number | null {
  const m = text.match(/(?:Time\s*Allowed|Duration|Time)\s*[:\-]?\s*([^\n|]{1,60})/i);
  if (!m) return null;
  const spec = m[1].toLowerCase();
  let minutes = 0;
  let found = false;
  const re = /(\d+(?:\.\d+)?|[a-z]+)\s*(?:and\s*)?(?:a\s*)?(half|hours?|hrs?|minutes?|mins?)\b/g;
  let r: RegExpExecArray | null;
  while ((r = re.exec(spec))) {
    const raw = r[1];
    let n = Number(raw);
    if (Number.isNaN(n)) n = NUMBER_WORDS[raw] ?? (raw === "a" || raw === "an" ? 1 : NaN);
    if (Number.isNaN(n)) continue;
    const unit = r[2];
    if (unit.startsWith("h")) minutes += n * 60;
    else if (unit.startsWith("half")) minutes += 30;
    else minutes += n;
    found = true;
  }
  if (/\bhalf\b/.test(spec) && !/half\s*(hour|hr)/.test(spec) && found) minutes += 30;
  return found && minutes > 0 ? Math.round(minutes) : null;
}

// First occurrence of each "Q.12)" style marker, with its page and vertical position.
const MARKER_RE = /(?:^|[^A-Za-z0-9])Q\.?\s*(\d{1,3})\s*[).:]/g;

export function questionMarkers(pdf: PdfText): Marker[] {
  const seen = new Map<number, Marker>();
  for (const page of pdf.pages) {
    // Position comes from the item that carries the marker; fall back to the page top.
    for (const it of page.items) {
      const m = it.str.match(/(?:^|[^A-Za-z0-9])Q\.?\s*(\d{1,3})\s*[).:]/);
      if (!m) continue;
      const n = Number(m[1]);
      if (!seen.has(n)) seen.set(n, { number: n, page: page.number, y: it.y });
    }
    for (const m of page.text.matchAll(MARKER_RE)) {
      const n = Number(m[1]);
      if (!seen.has(n)) seen.set(n, { number: n, page: page.number, y: 0 });
    }
  }
  return [...seen.values()].sort((a, b) => a.number - b.number);
}

export function totalFromMarkers(markers: Marker[]): number | null {
  if (!markers.length) return null;
  const max = markers[markers.length - 1].number;
  const present = new Set(markers.map((m) => m.number));
  let hits = 0;
  for (let n = 1; n <= max; n++) if (present.has(n)) hits++;
  return hits >= Math.ceil(max * 0.9) ? max : null;
}

// Answer letters read from "Ans) c" (or "Answer: (c)") lines, keyed by question number.
export function answerKeyFromText(fullText: string): Map<number, string> {
  const key = new Map<number, string>();
  const markers = [...fullText.matchAll(MARKER_RE)].map((m) => ({ n: Number(m[1]), at: m.index ?? 0 }));
  const ansRe = /Ans(?:wer)?\s*[).:\-]*\s*\(?([a-dA-D])\)?(?![A-Za-z])/g;
  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].at;
    const end = i + 1 < markers.length ? markers[i + 1].at : fullText.length;
    if (key.has(markers[i].n)) continue;
    const seg = fullText.slice(start, end);
    const m = ansRe.exec(seg);
    ansRe.lastIndex = 0;
    if (m) key.set(markers[i].n, m[1].toLowerCase());
  }
  return key;
}

// Most common "Subject:) Polity" value, as printed.
export function subjectFromText(fullText: string): string | null {
  const counts = new Map<string, number>();
  for (const m of fullText.matchAll(/Subject\s*:?\)?\s*([A-Za-z][A-Za-z &/-]{1,40}?)\s*(?=Topic|Subtopic|Source|\n|$)/g)) {
    const v = m[1].trim();
    if (!v) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [v, n] of counts) if (n > bestN) [best, bestN] = [v, n];
  return best;
}

// Does the solutions PDF print the question text and options, or only answers?
export function containsQuestionBodies(fullText: string, total: number): boolean {
  const a = (fullText.match(/(?:^|\s)a\)/g) ?? []).length;
  const d = (fullText.match(/(?:^|\s)d\)/g) ?? []).length;
  return a >= total * 0.8 && d >= total * 0.8;
}

export function planBatches(markers: Marker[], total: number, numPages: number, size = 10): Batch[] {
  const pageOf = new Map(markers.map((m) => [m.number, m.page]));
  const batches: Batch[] = [];
  for (let from = 1, i = 0; from <= total; from += size, i++) {
    const to = Math.min(total, from + size - 1);
    let pageFrom = pageOf.get(from) ?? 1;
    for (let n = from; n <= to && !pageOf.has(from); n++) if (pageOf.has(n)) pageFrom = pageOf.get(n)!;
    const next = pageOf.get(to + 1);
    const pageTo = next ?? numPages;
    batches.push({ index: i, from, to, pageFrom: Math.max(1, pageFrom), pageTo: Math.max(pageFrom, pageTo) });
  }
  return batches;
}
