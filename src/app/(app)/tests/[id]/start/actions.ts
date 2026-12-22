"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

export type StartInput = {
  testId: string;
  timerMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  askConfidence: boolean;
  mode?: "full" | "wrong_only";
};

// Creates a new attempt (attempt_no + 1) and opens it. Old attempts are never changed.
// A wrong-only attempt is limited to the questions answered wrongly in the user's latest finished
// full attempt; that subset is stored on the attempt so it never shifts afterwards.
export async function startAttempt(input: StartInput) {
  const user = await requireUser();
  const supabase = createAdminClient();

  const { data: test } = await supabase.from("tests").select("id, status").eq("id", input.testId).single();
  if (!test) throw new Error("Test not found");
  if (test.status === "parsing" || test.status === "failed") throw new Error("This paper is not ready yet");

  const { data: open } = await supabase
    .from("attempts")
    .select("id")
    .eq("test_id", input.testId)
    .eq("user_id", user.id)
    .eq("status", "in_progress")
    .maybeSingle();
  if (open) redirect(`/attempts/${open.id}`);

  const { data: last } = await supabase
    .from("attempts")
    .select("attempt_no")
    .eq("test_id", input.testId)
    .eq("user_id", user.id)
    .order("attempt_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const mode = input.mode === "wrong_only" ? "wrong_only" : "full";
  let questionIds: string[] | null = null;
  if (mode === "wrong_only") {
    const { data: latestFull } = await supabase
      .from("attempts")
      .select("id")
      .eq("test_id", input.testId)
      .eq("user_id", user.id)
      .eq("status", "submitted")
      .eq("mode", "full")
      .order("attempt_no", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!latestFull) throw new Error("Finish the full paper once before reattempting only the wrong answers");
    const { data: wrong } = await supabase.from("responses").select("question_id").eq("attempt_id", latestFull.id).eq("is_correct", false);
    questionIds = (wrong ?? []).map((r) => r.question_id as string);
    if (questionIds.length === 0) throw new Error("No wrong answers in your latest attempt");
  }

  const marksCorrect = Number(input.marksCorrect);
  const marksWrong = Math.abs(Number(input.marksWrong));
  if (!Number.isFinite(marksCorrect) || !Number.isFinite(marksWrong) || marksCorrect <= 0) {
    throw new Error("Marking must be numbers");
  }
  const timer = input.timerMinutes === null ? null : Math.max(1, Math.round(Number(input.timerMinutes)));

  const { data: attempt, error } = await supabase
    .from("attempts")
    .insert({
      test_id: input.testId,
      user_id: user.id,
      attempt_no: (last?.attempt_no ?? 0) + 1,
      mode,
      question_ids: questionIds,
      timer_minutes: timer,
      marks_correct: marksCorrect,
      marks_wrong: marksWrong,
      ask_confidence: input.askConfidence,
      status: "in_progress",
    })
    .select("id")
    .single();
  if (error || !attempt) throw new Error(`Could not start the attempt: ${error?.message ?? "unknown"}`);
  redirect(`/attempts/${attempt.id}`);
}
