import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AttemptRow, Confidence, OptionKey } from "./types";

// What the test screen may know about a question: never the answer or the explanation (rule 7).
export type AttemptQuestion = {
  id: string;
  testId: string; // the paper the question (and its image crops) belongs to
  number: number; // position in this attempt; in a practice attempt that is 1..n, not the printed number
  origin: { code: string; number: number } | null; // practice: where the question was printed
  body: string;
  options: Partial<Record<OptionKey, string | null>>;
  verified: boolean;
  questionImage: { path: string; page: number; width: number; height: number }[] | null; // shown when the paper has no text layer
};

export type AttemptResponse = {
  questionId: string;
  selected: OptionKey | null;
  confidence: Confidence | null;
  marked: boolean;
  timeSpent: number;
};

export type AttemptTest = {
  id: string | null; // null for a practice attempt
  code: string;
  title: string | null;
  subject: string | null;
  totalQuestions: number | null;
};

export type AttemptData = {
  attempt: AttemptRow;
  test: AttemptTest;
  questions: AttemptQuestion[];
  responses: AttemptResponse[];
};

// Loads an attempt under RLS, so another user's attempt simply comes back as null (rule 5).
export async function loadAttempt(attemptId: string): Promise<AttemptData | null> {
  const supabase = await createClient();
  const { data: attempt } = await supabase.from("attempts").select("*").eq("id", attemptId).maybeSingle();
  if (!attempt) return null;
  if (attempt.mode === "practice") return loadPracticeAttempt(supabase, attempt as AttemptRow);

  const [testRes, questionsRes, responsesRes] = await Promise.all([
    supabase.from("tests").select("id, code, title, subject, total_questions").eq("id", attempt.test_id).single(),
    supabase
      .from("questions_safe")
      .select("id, test_id, number, body, options, verified, question_image")
      .eq("test_id", attempt.test_id)
      .order("number")
      .then((res) => {
        // A wrong-only reattempt is limited to the questions fixed when it started.
        const ids = (attempt as { question_ids: string[] | null }).question_ids;
        if (!ids?.length || !res.data) return res;
        const keep = new Set(ids);
        return { ...res, data: res.data.filter((q) => keep.has(q.id as string)) };
      }),
    supabase
      .from("responses")
      .select("question_id, selected_option, confidence, marked_for_review, time_spent_seconds")
      .eq("attempt_id", attemptId),
  ]);
  if (!testRes.data) return null;

  return {
    attempt: attempt as AttemptRow,
    test: {
      id: testRes.data.id,
      code: testRes.data.code,
      title: testRes.data.title,
      subject: testRes.data.subject,
      totalQuestions: testRes.data.total_questions,
    },
    questions: (questionsRes.data ?? []).map((q) => ({
      id: q.id as string,
      testId: q.test_id as string,
      number: q.number as number,
      origin: null,
      body: q.body as string,
      options: (q.options ?? {}) as AttemptQuestion["options"],
      verified: Boolean(q.verified),
      questionImage: (q.question_image as AttemptQuestion["questionImage"]) ?? null,
    })),
    responses: (responsesRes.data ?? []).map((r) => ({
      questionId: r.question_id as string,
      selected: (r.selected_option as OptionKey | null) ?? null,
      confidence: (r.confidence as Confidence | null) ?? null,
      marked: Boolean(r.marked_for_review),
      timeSpent: Number(r.time_spent_seconds ?? 0),
    })),
  };
}

// A practice attempt: its questions come from several papers, in the shuffled order fixed when it
// started, and are numbered 1..n on screen. Still questions_safe only (rule 7).
async function loadPracticeAttempt(supabase: Awaited<ReturnType<typeof createClient>>, attempt: AttemptRow): Promise<AttemptData | null> {
  const ids = attempt.question_ids ?? [];
  const [questionsRes, responsesRes] = await Promise.all([
    supabase.from("questions_safe").select("id, test_id, number, body, options, verified, question_image").in("id", ids),
    supabase.from("responses").select("question_id, selected_option, confidence, marked_for_review, time_spent_seconds").eq("attempt_id", attempt.id),
  ]);
  const byId = new Map((questionsRes.data ?? []).map((q) => [q.id as string, q]));
  const testIds = [...new Set((questionsRes.data ?? []).map((q) => q.test_id as string))];
  const { data: tests } = testIds.length ? await supabase.from("tests").select("id, code").in("id", testIds) : { data: [] };
  const code = new Map((tests ?? []).map((t) => [t.id as string, t.code as string]));

  const questions: AttemptQuestion[] = [];
  for (const id of ids) {
    const q = byId.get(id);
    if (!q) continue;
    questions.push({
      id,
      testId: q.test_id as string,
      number: questions.length + 1,
      origin: { code: code.get(q.test_id as string) ?? "", number: q.number as number },
      body: q.body as string,
      options: (q.options ?? {}) as AttemptQuestion["options"],
      verified: Boolean(q.verified),
      questionImage: (q.question_image as AttemptQuestion["questionImage"]) ?? null,
    });
  }
  return {
    attempt,
    test: { id: null, code: "Practice", title: "Your mistakes, shuffled", subject: null, totalQuestions: questions.length },
    questions,
    responses: (responsesRes.data ?? []).map((r) => ({
      questionId: r.question_id as string,
      selected: (r.selected_option as OptionKey | null) ?? null,
      confidence: (r.confidence as Confidence | null) ?? null,
      marked: Boolean(r.marked_for_review),
      timeSpent: Number(r.time_spent_seconds ?? 0),
    })),
  };
}

// Seconds left on the clock, or null when the attempt has no timer. Never negative.
export function remainingSeconds(attempt: Pick<AttemptRow, "timer_minutes" | "started_at">, now = Date.now()): number | null {
  if (attempt.timer_minutes === null) return null;
  const elapsed = Math.floor((now - new Date(attempt.started_at).getTime()) / 1000);
  return Math.max(0, attempt.timer_minutes * 60 - elapsed);
}
