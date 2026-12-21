// New-paper pipeline: detect code -> register test -> transcribe in batches -> verify by code -> figures.
// Takes a service-role Supabase client so the same code runs from API routes and scripts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { downloadBytes, moveObject, removeObjects, uploadBytes } from "@/lib/storage";
import {
  answerKeyFromText,
  containsQuestionBodies,
  detectMinutes,
  detectTestCode,
  detectTitle,
  planBatches,
  questionMarkers,
  subjectFromText,
  totalFromMarkers,
  type Batch,
  type Marker,
} from "@/lib/pdf/analyze";
import { extractImages } from "@/lib/pdf/images";
import { slicePdf } from "@/lib/pdf/slice";
import { bodyText, extractText } from "@/lib/pdf/text";
import { transcribeBatch } from "./claude";
import type { ParsedQuestion } from "./schema";
import { normalizeForMatch, verifyNumbering, verifyQuestion } from "./verify";

export type ParseProgress = {
  batches: Batch[];
  done: number[];
  errors: Record<string, string>;
  solHasQuestions: boolean;
  solMarkers: Marker[];
  qpMarkers: Marker[];
  solPages: number;
  qpPages: number;
  usage: { input: number; output: number; cacheRead: number };
  verified?: { ok: number; failed: number; numbering: string[]; figures: number };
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

async function loadTest(supabase: SupabaseClient, testId: string): Promise<TestRecord> {
  const { data, error } = await supabase.from("tests").select("*").eq("id", testId).single();
  if (error || !data) throw new Error(`Test not found: ${error?.message ?? testId}`);
  return data as TestRecord;
}

// Step 1. Read the code from the uploaded PDFs and look it up. The user chooses nothing.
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

  const solMarkers = questionMarkers(sol);
  const qpMarkers = questionMarkers(qp);
  const total = totalFromMarkers(solMarkers) ?? totalFromMarkers(qpMarkers);
  if (!total) throw new Error("Could not find numbered questions (Q.1, Q.2, ...) in the PDFs");

  const progress: ParseProgress = {
    batches: planBatches(solMarkers, total, sol.numPages),
    done: [],
    errors: {},
    solHasQuestions: containsQuestionBodies(sol.fullText, total),
    solMarkers,
    qpMarkers,
    solPages: sol.numPages,
    qpPages: qp.numPages,
    usage: { input: 0, output: 0, cacheRead: 0 },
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

export type BatchResult = {
  complete: boolean;
  batchIndex: number | null;
  done: number;
  total: number;
  questionsSaved: number;
  error?: string;
};

// Step 2. Transcribe the next unfinished batch. One Claude call (two on a retry) per invocation.
export async function runNextBatch(supabase: SupabaseClient, testId: string): Promise<BatchResult> {
  const test = await loadTest(supabase, testId);
  const progress = test.parse_progress;
  if (!progress || !test.sol_pdf_path || !test.qp_pdf_path) throw new Error("Test has no parse plan");
  const pending = progress.batches.find((b) => !progress.done.includes(b.index));
  const total = progress.batches.length;
  if (!pending) return { complete: true, batchIndex: null, done: total, total, questionsSaved: 0 };

  const solBytes = await downloadBytes(supabase, test.sol_pdf_path);
  const solSlice = await slicePdf(solBytes, pending.pageFrom, pending.pageTo);
  const numbers: number[] = [];
  for (let n = pending.from; n <= pending.to; n++) numbers.push(n);

  let qpSlice: Uint8Array | undefined;
  if (!progress.solHasQuestions) {
    const qpPage = new Map(progress.qpMarkers.map((m) => [m.number, m.page]));
    const from = qpPage.get(pending.from) ?? 1;
    const to = qpPage.get(pending.to + 1) ?? progress.qpPages;
    qpSlice = await slicePdf(await downloadBytes(supabase, test.qp_pdf_path), from, Math.max(from, to));
  }

  try {
    const result = await transcribeBatch({
      numbers,
      solutionsPdf: solSlice,
      solutionsFirstPage: pending.pageFrom,
      questionPdf: qpSlice,
    });
    const solPage = new Map(progress.solMarkers.map((m) => [m.number, m.page]));
    const rows = result.questions
      .filter((q) => numbers.includes(q.number))
      .map((q) => ({
        test_id: testId,
        number: q.number,
        body: q.body,
        options: q.options,
        correct_option: q.correct_option,
        explanation: q.explanation,
        subject: q.subject,
        topic: q.topic,
        source: q.source,
        sources: q.sources,
        // The page comes from the text layer when we have it; Claude's value is the fallback.
        sol_page: solPage.get(q.number) ?? q.sol_page,
        verified: false,
        verify_errors: null,
      }));
    if (rows.length) {
      const { error } = await supabase.from("questions").upsert(rows, { onConflict: "test_id,number" });
      if (error) throw new Error(`Could not save questions: ${error.message}`);
    }
    const next: ParseProgress = {
      ...progress,
      done: [...progress.done, pending.index].sort((a, b) => a - b),
      usage: {
        input: progress.usage.input + result.usage.input,
        output: progress.usage.output + result.usage.output,
        cacheRead: progress.usage.cacheRead + result.usage.cacheRead,
      },
    };
    delete next.errors[String(pending.index)];
    await supabase.from("tests").update({ parse_progress: next }).eq("id", testId);
    return { complete: next.done.length === total, batchIndex: pending.index, done: next.done.length, total, questionsSaved: rows.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const next: ParseProgress = { ...progress, errors: { ...progress.errors, [pending.index]: message } };
    await supabase.from("tests").update({ parse_progress: next }).eq("id", testId);
    return { complete: false, batchIndex: pending.index, done: progress.done.length, total, questionsSaved: 0, error: message };
  }
}

export type VerifySummary = {
  status: "ready" | "needs_check";
  total: number;
  verified: number;
  failed: { number: number; errors: string[] }[];
  numbering: string[];
  figures: number;
};

// Step 3. Verify every question against the text layer, cut out figures, settle the test status.
export async function verifyTest(supabase: SupabaseClient, testId: string): Promise<VerifySummary> {
  const test = await loadTest(supabase, testId);
  if (!test.sol_pdf_path || !test.qp_pdf_path) throw new Error("Test has no PDFs");
  const { data: qrows } = await supabase.from("questions").select("*").eq("test_id", testId).order("number");
  const questions = (qrows ?? []) as (ParsedQuestion & { id: string })[];

  const [qpBytes, solBytes] = await Promise.all([
    downloadBytes(supabase, test.qp_pdf_path),
    downloadBytes(supabase, test.sol_pdf_path),
  ]);
  const [qp, sol] = await Promise.all([extractText(qpBytes), extractText(solBytes)]);
  const ctx = {
    solNorm: normalizeForMatch(bodyText(sol)),
    qpNorm: normalizeForMatch(bodyText(qp)),
    answerKey: answerKeyFromText(sol.fullText),
    hasExplanations: /Exp(?:lanation)?\s*[).:]/.test(sol.fullText),
  };

  const total = test.total_questions ?? questions.length;
  const numbering = verifyNumbering(questions.map((q) => q.number), total);
  const failed: VerifySummary["failed"] = [];
  let verifiedCount = 0;
  for (const q of questions) {
    const r = verifyQuestion(q, ctx);
    if (r.verified) verifiedCount++;
    else failed.push({ number: q.number, errors: r.errors });
    await supabase
      .from("questions")
      .update({ verified: r.verified, verify_errors: r.verified ? null : r.errors })
      .eq("id", q.id);
  }

  // Figures: raster images in the solutions PDF, attached to the question whose solution covers them.
  const markers = (test.parse_progress?.solMarkers ?? questionMarkers(sol)).slice().sort((a, b) => a.page - b.page || a.y - b.y);
  const images = await extractImages(solBytes);
  const figuresByNumber = new Map<number, { path: string; page: number; bbox: number[]; width: number; height: number }[]>();
  for (const img of images) {
    // the last question marker at or above the image on the same page, else the last one on an earlier page
    let owner: Marker | null = null;
    for (const m of markers) {
      if (m.page < img.page || (m.page === img.page && m.y <= img.bbox[1] + 2)) owner = m;
      else break;
    }
    if (!owner) continue;
    const list = figuresByNumber.get(owner.number) ?? [];
    const path = `tests/${test.coaching_id}/${test.code}/figures/q${owner.number}-${list.length + 1}.png`;
    await uploadBytes(supabase, path, img.png, "image/png");
    list.push({ path, page: img.page, bbox: img.bbox, width: img.width, height: img.height });
    figuresByNumber.set(owner.number, list);
  }
  let figureCount = 0;
  for (const q of questions) {
    const figs = figuresByNumber.get(q.number) ?? null;
    if (figs) figureCount += figs.length;
    await supabase.from("questions").update({ figures: figs }).eq("id", q.id);
  }

  const subjects = new Map<string, number>();
  for (const q of questions) if (q.subject) subjects.set(q.subject, (subjects.get(q.subject) ?? 0) + 1);
  const subject = [...subjects.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? test.subject;

  const status: VerifySummary["status"] = failed.length === 0 && numbering.length === 0 ? "ready" : "needs_check";
  const progress = test.parse_progress
    ? { ...test.parse_progress, verified: { ok: verifiedCount, failed: failed.length, numbering, figures: figureCount } }
    : null;
  await supabase.from("tests").update({ status, subject, parse_progress: progress }).eq("id", testId);

  return { status, total: questions.length, verified: verifiedCount, failed, numbering, figures: figureCount };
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
