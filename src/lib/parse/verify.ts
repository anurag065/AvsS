// Code-only verification of what Claude transcribed, against the PDF text layer.
import type { ParsedQuestion } from "./schema";

// Both sides are reduced to [a-z0-9] so whitespace, hyphenation, quotes, dashes, Markdown
// punctuation and unmapped glyphs (U+FFFD) cannot cause false mismatches.
export function normalizeForMatch(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

// Share of fixed-length chunks of `needle` that occur in `hay` (both normalised).
export function chunkCoverage(hay: string, needle: string, chunk = 40): number {
  if (!needle) return 1;
  if (needle.length <= chunk) return hay.includes(needle) ? 1 : 0;
  let hits = 0;
  let total = 0;
  for (let i = 0; i < needle.length; i += chunk) {
    const piece = needle.slice(i, i + chunk);
    if (piece.length < 12) continue; // a tiny tail says nothing
    total++;
    if (hay.includes(piece)) hits++;
  }
  return total ? hits / total : 1;
}

export type VerifyContext = {
  solNorm: string; // normalised full text of the solutions PDF
  qpNorm: string; // normalised full text of the question paper (may equal solNorm)
  answerKey: Map<number, string>; // from "Ans)" lines
  hasExplanations: boolean; // does the solutions PDF print "Exp)" blocks at all
};

export type VerifyResult = { verified: boolean; errors: string[] };

function foundIn(ctx: VerifyContext, text: string, minCoverage: number): boolean {
  const n = normalizeForMatch(text);
  if (!n) return false;
  if (ctx.solNorm.includes(n) || ctx.qpNorm.includes(n)) return true;
  return Math.max(chunkCoverage(ctx.solNorm, n), chunkCoverage(ctx.qpNorm, n)) >= minCoverage;
}

export function verifyQuestion(q: ParsedQuestion, ctx: VerifyContext): VerifyResult {
  const errors: string[] = [];

  // a. answer letter must equal the "Ans)" line
  const key = ctx.answerKey.get(q.number);
  if (!key) errors.push("No 'Ans)' line found in the solutions PDF for this question");
  else if (!q.correct_option) errors.push(`Answer missing; the PDF prints '${key}'`);
  else if (q.correct_option !== key) errors.push(`Answer '${q.correct_option}' differs from the PDF's '${key}'`);

  // c. structure
  const opts = ["a", "b", "c", "d"] as const;
  const present = opts.filter((k) => (q.options[k] ?? "").trim().length > 0);
  if (present.length !== 4) errors.push(`Expected 4 options, found ${present.length}`);
  if (!q.body.trim()) errors.push("Question text is empty");

  // b. text must exist in the PDF
  if (q.body.trim() && !foundIn(ctx, q.body, 0.9)) errors.push("Question text not found in the PDF");
  for (const k of present) {
    if (!foundIn(ctx, q.options[k]!, 0.9)) errors.push(`Option ${k} not found in the PDF`);
  }
  if (q.explanation) {
    const cov = chunkCoverage(ctx.solNorm, normalizeForMatch(q.explanation));
    if (cov < 0.95) errors.push(`Explanation only ${Math.round(cov * 100)}% matched in the PDF`);
  } else if (ctx.hasExplanations) {
    errors.push("Explanation missing although the PDF prints one");
  }
  for (const [field, value] of [["subject", q.subject], ["topic", q.topic]] as const) {
    if (value && !ctx.solNorm.includes(normalizeForMatch(value))) errors.push(`${field} '${value}' not found in the PDF`);
  }

  return { verified: errors.length === 0, errors };
}

// Test-level check: numbers 1..N present once each.
export function verifyNumbering(numbers: number[], total: number): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const n of numbers) {
    if (seen.has(n)) errors.push(`Question ${n} appears twice`);
    seen.add(n);
  }
  for (let n = 1; n <= total; n++) if (!seen.has(n)) errors.push(`Question ${n} is missing`);
  for (const n of seen) if (n < 1 || n > total) errors.push(`Unexpected question number ${n}`);
  return errors;
}
