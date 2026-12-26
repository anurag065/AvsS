"use server";

import { redirect } from "next/navigation";
import { submitAttempt } from "@/lib/attempts/submit";
import { requireUser } from "@/lib/auth/session";
import type { Confidence, OptionKey } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/server";

const OPTIONS = new Set(["a", "b", "c", "d"]);
const CONFIDENCES = new Set([100, 75, 50, 0]);

export type SaveInput = {
  attemptId: string;
  questionId: string;
  selected: OptionKey | null;
  confidence: Confidence | null;
  marked: boolean;
  timeSpentDelta: number; // seconds spent on the question since the last save
};

// Stores one question's state for an open attempt. Runs under RLS as the signed-in user, so it
// can only touch the caller's own attempt; the answer is never read here.
export async function saveResponse(input: SaveInput): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireUser();
  const selected = input.selected !== null && OPTIONS.has(input.selected) ? input.selected : null;
  const confidence =
    selected !== null && input.confidence !== null && CONFIDENCES.has(input.confidence) ? input.confidence : null;
  const delta = Math.max(0, Math.min(Math.round(Number(input.timeSpentDelta) || 0), 6 * 60 * 60));

  const supabase = await createClient();
  const { data: attempt } = await supabase
    .from("attempts")
    .select("id, status, test_id, mode, question_ids")
    .eq("id", input.attemptId)
    .maybeSingle();
  if (!attempt) return { ok: false, error: "Attempt not found" };
  if (attempt.status !== "in_progress") return { ok: false, error: "This attempt is already submitted" };

  if (attempt.mode === "practice") {
    // Practice questions are the ids fixed when the attempt started, across papers.
    if (!((attempt.question_ids as string[] | null) ?? []).includes(input.questionId)) return { ok: false, error: "Question not in this practice" };
  } else {
    const { data: question } = await supabase
      .from("questions_safe")
      .select("id")
      .eq("id", input.questionId)
      .eq("test_id", attempt.test_id)
      .maybeSingle();
    if (!question) return { ok: false, error: "Question not in this test" };
  }

  const { data: existing } = await supabase
    .from("responses")
    .select("time_spent_seconds")
    .eq("attempt_id", input.attemptId)
    .eq("question_id", input.questionId)
    .maybeSingle();

  const { error } = await supabase.from("responses").upsert(
    {
      attempt_id: input.attemptId,
      question_id: input.questionId,
      selected_option: selected,
      confidence,
      marked_for_review: Boolean(input.marked),
      time_spent_seconds: Number(existing?.time_spent_seconds ?? 0) + delta,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "attempt_id,question_id" },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// Closes the attempt and opens the result.
export async function submit(attemptId: string) {
  const user = await requireUser();
  const outcome = await submitAttempt(attemptId, user.id);
  if (outcome === "not-found") throw new Error("Attempt not found");
  redirect(`/attempts/${attemptId}/result`);
}
