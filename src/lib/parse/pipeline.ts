// New-paper pipeline, all code: detect code -> register -> per batch: read the text layer with
// coordinates, cut solution and question images out of rendered pages -> code checks.
// Claude is never asked for text. A positions-only Claude fallback exists behind PARSER_FALLBACK.
// Takes a service-role Supabase client so the same code runs from API routes and scripts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { downloadBytes, moveObject, removeObjects, removePrefix, uploadBytes } from "@/lib/storage";
import { detectMinutes, detectTestCode, detectTitle, subjectFromText } from "@/lib/pdf/analyze";
import {
  buildDoc,
  declaredTotal,
  hasTextLayer,
  questionLayout,
  solutionLayout,
  type QuestionEntry,
  type Rect,
  type SolutionEntry,
} from "@/lib/pdf/layout";
import { PageRenderer } from "@/lib/pdf/render";
import { extractText, type PdfText } from "@/lib/pdf/text";
import { fallbackEnabled, locateQuestions, type FallbackLog } from "./claude";
import type { LocatedQuestion } from "./schema";
import { verifyNumbering, verifyQuestion } from "./verify";

export type Batch = { index: number; from: number; to: number; pageFrom: number; pageTo: number };

export type ParseProgress = {
  batches: Batch[];
  done: number[];
  errors: Record<string, string>;
  solPages: number;
  qpPages: number;
  total: number;
  declared: number | null;
  textLayer: { qp: boolean; sol: boolean };
  found: { qp: number; sol: number }; // questions the code located in each PDF
  fallback: FallbackLog[]; // every Claude call, with its cost
  located: { qp: LocatedQuestion[]; sol: LocatedQuestion[] } | null; // positions from the fallback
  verified?: { ok: number; failed: number; numbering: string[]; solutionImages: number; questionImages: number };
};

export type TestRecord = {
  id: string;
  coaching_id: string;
  code: string;
  title: string | null;
  subject: string | null;
  total_questions: number | null;
  default_minutes: number | null;
  marks_correct: number;
  marks_wrong: number;
  status: "parsing" | "ready" | "needs_check" | "failed";
  qp_pdf_path: string | null;
  sol_pdf_path: string | null;
  parse_progress: ParseProgress | null;
};

export type DetectResult = {
  test: TestRecord;
  existing: boolean; // true: found in the library, nothing was parsed
  needsParsing: boolean; // status is parsing (new, or an earlier run stopped half way)
};

export type StoredImage = { path: string; page: number; width: number; height: number };

async function loadTest(supabase: SupabaseClient, testId: string): Promise<TestRecord> {
  const { data, error } = await supabase.from("tests").select("*").eq("id", testId).single();
  if (error || !data) throw new Error(`Test not found: ${error?.message ?? testId}`);
  return data as TestRecord;
}

function planBatches(solEntries: Map<number, { page: number }>, total: number, numPages: number, size = 10): Batch[] {
  const batches: Batch[] = [];
  for (let from = 1, i = 0; from <= total; from += size, i++) {
    const to = Math.min(total, from + size - 1);
    let pageFrom = numPages;
    let pageTo = 1;
    for (let n = from; n <= to; n++) {
      const p = solEntries.get(n)?.page;
      if (p) {
        pageFrom = Math.min(pageFrom, p);
        pageTo = Math.max(pageTo, p);
      }
    }
    const next = solEntries.get(to + 1)?.page;
    if (pageFrom > pageTo) [pageFrom, pageTo] = [1, numPages];
    batches.push({ index: i, from, to, pageFrom, pageTo: Math.max(pageTo, next ?? pageTo) });
  }
  return batches;
}

// ---- fallback: positions only -----------------------------------------------------------------

async function locateWithClaude(
  document: "question-paper" | "solutions",
  bytes: Uint8Array,
  pdf: PdfText,
  reason: string,
  expectedTotal: number | null,
  logs: FallbackLog[],
): Promise<LocatedQuestion[]> {
  const renderer = new PageRenderer(bytes);
  const out: LocatedQuestion[] = [];
  try {
    const CHUNK = 40;
    for (let start = 1; start <= pdf.numPages; start += CHUNK) {
      const pages = [];
      for (let p = start; p < Math.min(pdf.numPages + 1, start + CHUNK); p++) {
        const img = await renderer.pageJpeg(p, 1.5);
        const pg = pdf.pages[p - 1];
        pages.push({ page: p, jpeg: img.bytes, width: img.width, height: img.height, pointsWidth: pg.width, pointsHeight: pg.height });
        renderer.release(p);
      }
      const r = await locateQuestions({ document, pages, reason, expectedTotal });
      logs.push(r.log);
      out.push(...r.questions);
    }
  } finally {
    await renderer.close();
  }
  return out;
}

// Turns fallback positions into crop rectangles. Columns are halves of the page.
function rectsFromLocated(q: LocatedQuestion | undefined, pdf: PdfText): Rect[] {
  if (!q) return [];
  return q.spans
    .filter((s) => s.page >= 1 && s.page <= pdf.numPages && s.y_bottom > s.y_top)
    .map((s) => {
      const pg = pdf.pages[s.page - 1];
      const margin = pg.width * 0.05;
      const x0 = s.column === 1 ? pg.width / 2 : margin;
      const x1 = s.column === 0 ? pg.width / 2 : pg.width - margin;
      return { page: s.page, x0, y0: Math.max(0, s.y_top - 2), x1, y1: Math.min(pg.height, s.y_bottom + 2) };
    });
}

// ---- step 1: detect and register ------------------------------------------------------------

export async function detectAndRegister(
  supabase: SupabaseClient,
  input: { coachingSlug: string; qpPath: string; solPath: string; userId: string | null },
): Promise<DetectResult> {
  const { data: coaching } = await supabase.from("coachings").select("id, slug").eq("slug", input.coachingSlug).single();
  if (!coaching) throw new Error(`Unknown coaching: ${input.coachingSlug}`);

  const [qpBytes, solBytes] = await Promise.all([
    downloadBytes(supabase, input.qpPath),
    downloadBytes(supabase, input.solPath),
  ]);
  const [qp, sol] = await Promise.all([extractText(qpBytes), extractText(solBytes)]);

  const solCode = detectTestCode(sol.fullText);
  const qpCode = detectTestCode(qp.fullText);
  const code = solCode ?? qpCode;
  if (!code) throw new Error("No test code found on the first pages of either PDF");
  if (solCode && qpCode && solCode !== qpCode) {
    throw new Error(`The two PDFs carry different test codes (${qpCode} and ${solCode})`);
  }

  const { data: found } = await supabase
    .from("tests")
    .select("*")
    .eq("coaching_id", coaching.id)
    .eq("code", code)
    .maybeSingle();
  if (found) {
    // Already in the library: do not store the PDFs again.
    await removeObjects(supabase, [input.qpPath, input.solPath]);
    const test = found as TestRecord;
    return { test, existing: true, needsParsing: test.status === "parsing" };
  }

  const textLayer = { qp: hasTextLayer(qp), sol: hasTextLayer(sol) };
  const qpEntries = textLayer.qp ? questionLayout(buildDoc(qp)) : [];
  const solEntries = textLayer.sol ? solutionLayout(buildDoc(sol)) : [];
  const declared = declaredTotal(qp.fullText) ?? declaredTotal(sol.fullText);
  const foundTotal = Math.max(qpEntries.at(-1)?.number ?? 0, solEntries.at(-1)?.number ?? 0);
  let total = declared ?? foundTotal;

  // Positions-only fallback: only when a text layer is missing or the code found too few questions.
  const fallback: FallbackLog[] = [];
  let located: ParseProgress["located"] = null;
  const short = (n: number) => total > 0 && n < Math.ceil(total * 0.9);
  const needQp = !textLayer.qp || short(qpEntries.length);
  const needSol = !textLayer.sol || short(solEntries.length);
  if ((needQp || needSol) && fallbackEnabled()) {
    const reason = !textLayer.qp || !textLayer.sol ? "no text layer" : `code found ${qpEntries.length}/${solEntries.length} of ${total}`;
    located = {
      qp: needQp ? await locateWithClaude("question-paper", qpBytes, qp, reason, total || null, fallback) : [],
      sol: needSol ? await locateWithClaude("solutions", solBytes, sol, reason, total || null, fallback) : [],
    };
    total = Math.max(total, ...located.qp.map((q) => q.number), ...located.sol.map((q) => q.number));
  }
  if (!total) throw new Error("Could not find numbered questions (Q.1, Q.2, ...) in the PDFs");

  const solPages = new Map<number, { page: number }>();
  for (const s of solEntries) solPages.set(s.number, { page: s.page });
  for (const l of located?.sol ?? []) if (!solPages.has(l.number) && l.spans[0]) solPages.set(l.number, { page: l.spans[0].page });

  const progress: ParseProgress = {
    batches: planBatches(solPages, total, sol.numPages),
    done: [],
    errors: {},
    solPages: sol.numPages,
    qpPages: qp.numPages,
    total,
    declared,
    textLayer,
    found: { qp: qpEntries.length, sol: solEntries.length },
    fallback,
    located,
  };

  const base = `tests/${coaching.slug}/${code}`;
  const qpFinal = `${base}/question-paper.pdf`;
  const solFinal = `${base}/solutions.pdf`;
  await moveObject(supabase, input.qpPath, qpFinal);
  await moveObject(supabase, input.solPath, solFinal);

  const { data: inserted, error } = await supabase
    .from("tests")
    .insert({
      coaching_id: coaching.id,
      code,
      title: detectTitle(qp.fullText, code) ?? detectTitle(sol.fullText, code),
      subject: subjectFromText(sol.fullText),
      total_questions: total,
      default_minutes: detectMinutes(qp.fullText) ?? detectMinutes(sol.fullText),
      status: "parsing",
      qp_pdf_path: qpFinal,
      sol_pdf_path: solFinal,
      parse_progress: progress,
      created_by: input.userId,
    })
    .select("*")
    .single();
  if (error || !inserted) throw new Error(`Could not register the test: ${error?.message ?? "unknown"}`);
  return { test: inserted as TestRecord, existing: false, needsParsing: true };
}

// ---- step 2: one batch -------------------------------------------------------------------------

export type BatchResult = {
  complete: boolean;
  batchIndex: number | null;
  done: number;
  total: number;
  questionsSaved: number;
  error?: string;
};

export function imageBase(test: Pick<TestRecord, "sol_pdf_path">): string {
  return (test.sol_pdf_path ?? "").replace(/\/[^/]*$/, "");
}

async function cropAndStore(
  supabase: SupabaseClient,
  renderer: PageRenderer,
  rects: Rect[],
  pathFor: (k: number) => string,
): Promise<StoredImage[]> {
  const out: StoredImage[] = [];
  for (let k = 0; k < rects.length; k++) {
    const img = await renderer.crop(rects[k]);
    const path = pathFor(k + 1);
    await uploadBytes(supabase, path, img.bytes, img.contentType);
    out.push({ path, page: rects[k].page, width: img.width, height: img.height });
  }
  return out;
}

type BatchContext = {
  test: TestRecord;
  qp: PdfText;
  sol: PdfText;
  qpEntries: Map<number, QuestionEntry>;
  solEntries: Map<number, SolutionEntry>;
  locatedQp: Map<number, LocatedQuestion>;
  locatedSol: Map<number, LocatedQuestion>;
  qr: PageRenderer;
  sr: PageRenderer;
};

// Downloads both PDFs and reads their text layers once for a run of batches.
async function openBatchContext(supabase: SupabaseClient, test: TestRecord): Promise<BatchContext> {
  const progress = test.parse_progress!;
  const [qpBytes, solBytes] = await Promise.all([downloadBytes(supabase, test.qp_pdf_path!), downloadBytes(supabase, test.sol_pdf_path!)]);
  const [qp, sol] = await Promise.all([extractText(qpBytes), extractText(solBytes)]);
  const qpEntries = new Map<number, QuestionEntry>();
  const solEntries = new Map<number, SolutionEntry>();
  if (progress.textLayer.qp) for (const q of questionLayout(buildDoc(qp))) qpEntries.set(q.number, q);
  if (progress.textLayer.sol) for (const e of solutionLayout(buildDoc(sol))) solEntries.set(e.number, e);
  return {
    test,
    qp,
    sol,
    qpEntries,
    solEntries,
    locatedQp: new Map((progress.located?.qp ?? []).map((q) => [q.number, q])),
    locatedSol: new Map((progress.located?.sol ?? []).map((q) => [q.number, q])),
    qr: new PageRenderer(qpBytes),
    sr: new PageRenderer(solBytes),
  };
}

// Builds the questions of one batch: text and options from the paper, answer and tags from the
// key, image crops of both. Rows are upserted, so a retried batch overwrites itself.
async function processBatch(supabase: SupabaseClient, ctx: BatchContext, pending: Batch): Promise<number> {
  const testId = ctx.test.id;
  const base = imageBase(ctx.test);
  const rows = [];
  for (let n = pending.from; n <= pending.to; n++) {
    const q = ctx.qpEntries.get(n);
    const e = ctx.solEntries.get(n);
    const qRects = q?.crops.length ? q.crops : rectsFromLocated(ctx.locatedQp.get(n), ctx.qp);
    const sRects = e?.crops.length ? e.crops : rectsFromLocated(ctx.locatedSol.get(n), ctx.sol);
    const questionImage = await cropAndStore(supabase, ctx.qr, qRects, (k) => `${base}/questions/q${n}-${k}.webp`);
    const solutionImages = await cropAndStore(supabase, ctx.sr, sRects, (k) => `${base}/solutions/q${n}-${k}.webp`);
    rows.push({
      test_id: testId,
      number: n,
      body: q?.body ?? "",
      options: q?.options ?? { a: null, b: null, c: null, d: null },
      correct_option: e?.answer ?? null,
      explanation: null,
      subject: e?.subject ?? null,
      topic: e?.topic ?? null,
      source: e?.source ?? null,
      sources: e?.sources ?? null,
      sol_page: e?.ansPage ?? e?.page ?? solutionImages[0]?.page ?? null,
      figures: null,
      solution_images: solutionImages.length ? solutionImages : null,
      question_image: questionImage.length ? questionImage : null,
      verified: false,
      verify_errors: null,
    });
  }
  const { error } = await supabase.from("questions").upsert(rows, { onConflict: "test_id,number" });
  if (error) throw new Error(`Could not save questions: ${error.message}`);
  return rows.length;
}

export type RunResult = BatchResult & { verify?: VerifySummary };

// Runs pending batches one after another until the paper is complete, a batch fails, or the time
// budget is used up (the caller then calls again). When the last batch lands the checks run too,
// so a paper goes from "parsing" straight to "ready" or "needs_check" with nothing in between.
export async function runBatches(
  supabase: SupabaseClient,
  testId: string,
  opts: { budgetMs?: number; maxBatches?: number } = {},
): Promise<RunResult> {
  const budgetMs = opts.budgetMs ?? 4 * 60 * 1000;
  const maxBatches = opts.maxBatches ?? Infinity;
  const startedAt = Date.now();
  const test = await loadTest(supabase, testId);
  let progress = test.parse_progress;
  if (!progress || !test.sol_pdf_path || !test.qp_pdf_path) throw new Error("Test has no parse plan");
  const total = progress.batches.length;
  const nextPending = () => progress!.batches.find((b) => !progress!.done.includes(b.index));

  let pending = nextPending();
  if (!pending) {
    const verify = test.status === "parsing" ? await verifyTest(supabase, testId) : undefined;
    return { complete: true, batchIndex: null, done: total, total, questionsSaved: 0, verify };
  }

  let ctx: BatchContext | null = null;
  let saved = 0;
  let ran = 0;
  let lastIndex: number | null = null;
  try {
    ctx = await openBatchContext(supabase, test);
    while (pending && ran < maxBatches) {
      lastIndex = pending.index;
      try {
        saved += await processBatch(supabase, ctx, pending);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        progress = { ...progress, errors: { ...progress.errors, [pending.index]: message } };
        await supabase.from("tests").update({ parse_progress: progress }).eq("id", testId);
        return { complete: false, batchIndex: pending.index, done: progress.done.length, total, questionsSaved: saved, error: message };
      }
      progress = { ...progress, done: [...progress.done, pending.index].sort((a, b) => a - b) };
      delete progress.errors[String(pending.index)];
      await supabase.from("tests").update({ parse_progress: progress }).eq("id", testId);
      ran++;
      pending = nextPending();
      if (pending && Date.now() - startedAt > budgetMs) break;
    }
  } finally {
    if (ctx) await Promise.all([ctx.qr.close(), ctx.sr.close()]);
  }

  const complete = progress.done.length === total;
  const verify = complete ? await verifyTest(supabase, testId) : undefined;
  return { complete, batchIndex: lastIndex, done: progress.done.length, total, questionsSaved: saved, verify };
}

// One batch only; kept for scripts that step through a paper.
export function runNextBatch(supabase: SupabaseClient, testId: string): Promise<RunResult> {
  return runBatches(supabase, testId, { maxBatches: 1 });
}

// Removes a paper that was never finished: its questions (by cascade), its PDFs and every crop.
// Only papers still parsing or failed may be discarded; a finished paper is kept with its attempts.
export async function discardTest(supabase: SupabaseClient, testId: string, opts: { force?: boolean } = {}): Promise<{ code: string; objects: number }> {
  const test = await loadTest(supabase, testId);
  if (!opts.force && test.status !== "parsing" && test.status !== "failed") throw new Error("Only an unfinished paper can be discarded");
  const base = imageBase(test);
  const objects = base ? await removePrefix(supabase, base) : 0;
  const { error } = await supabase.from("tests").delete().eq("id", testId);
  if (error) throw new Error(`Could not delete the paper: ${error.message}`);
  return { code: test.code, objects };
}

// ---- step 3: checks ------------------------------------------------------------------------------

export type VerifySummary = {
  status: "ready" | "needs_check";
  total: number;
  verified: number;
  failed: { number: number; errors: string[] }[];
  numbering: string[];
  solutionImages: number;
  questionImages: number;
};

export async function verifyTest(supabase: SupabaseClient, testId: string): Promise<VerifySummary> {
  const test = await loadTest(supabase, testId);
  const { data: qrows } = await supabase
    .from("questions")
    .select("id, number, body, options, correct_option, subject, solution_images, question_image")
    .eq("test_id", testId)
    .order("number");
  const questions = (qrows ?? []) as {
    id: string;
    number: number;
    body: string | null;
    options: Record<string, string | null> | null;
    correct_option: string | null;
    subject: string | null;
    solution_images: unknown[] | null;
    question_image: unknown[] | null;
  }[];

  const total = test.total_questions ?? questions.length;
  const numbering = verifyNumbering(questions.map((q) => q.number), total);
  const failed: VerifySummary["failed"] = [];
  let verifiedCount = 0;
  let solutionImages = 0;
  let questionImages = 0;
  for (const q of questions) {
    const errors = verifyQuestion(q);
    solutionImages += q.solution_images?.length ?? 0;
    questionImages += q.question_image?.length ?? 0;
    if (errors.length === 0) verifiedCount++;
    else failed.push({ number: q.number, errors });
    await supabase
      .from("questions")
      .update({ verified: errors.length === 0, verify_errors: errors.length ? errors : null })
      .eq("id", q.id);
  }

  const subjects = new Map<string, number>();
  for (const q of questions) if (q.subject) subjects.set(q.subject, (subjects.get(q.subject) ?? 0) + 1);
  const subject = [...subjects.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? test.subject;

  const status: VerifySummary["status"] = failed.length === 0 && numbering.length === 0 ? "ready" : "needs_check";
  const progress = test.parse_progress
    ? { ...test.parse_progress, verified: { ok: verifiedCount, failed: failed.length, numbering, solutionImages, questionImages } }
    : null;
  await supabase.from("tests").update({ status, subject, parse_progress: progress }).eq("id", testId);

  return { status, total: questions.length, verified: verifiedCount, failed, numbering, solutionImages, questionImages };
}

// After a manual correction: a flagged question becomes verified and the test status is settled again.
export async function settleTestStatus(supabase: SupabaseClient, testId: string) {
  const { count } = await supabase
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("test_id", testId)
    .eq("verified", false);
  const status = (count ?? 0) > 0 ? "needs_check" : "ready";
  await supabase.from("tests").update({ status }).eq("id", testId);
  return status;
}
