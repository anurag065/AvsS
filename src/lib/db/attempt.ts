import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AttemptRow, Confidence, OptionKey } from "./types";

// What the test screen may know about a question: never the answer or the explanation (rule 7).
export type AttemptQuestion = {
  id: string;
  number: number;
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
  id: string;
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

  const [testRes, questionsRes, responsesRes] = await Promise.all([
    supabase.from("tests").select("id, code, title, subject, total_questions").eq("id", attempt.test_id).single(),
    supabase
      .from("questions_safe")
      .select("id, number, body, options, verified, question_image")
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
      number: q.number as number,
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

// Seconds left on the clock, or null when the attempt has no timer. Never negative.
export function remainingSeconds(attempt: Pick<AttemptRow, "timer_minutes" | "started_at">, now = Date.now()): number | null {
  if (attempt.timer_minutes === null) return null;
  const elapsed = Math.floor((now - new Date(attempt.started_at).getTime()) / 1000);
  return Math.max(0, attempt.timer_minutes * 60 - elapsed);
}
